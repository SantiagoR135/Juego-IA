const express = require('express');
const cors = require('cors');
const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const app = express();
const PORT = process.env.PORT || 3000;
const DATA_DIR = path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'scores.db');
const LEGACY_SCORES_FILE = path.join(DATA_DIR, 'scores.json');

// Middlewares
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Inicialización de Base de Datos Real SQLite (Cero Mocks)
let db;

function initDatabase() {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }

    db = new DatabaseSync(DB_FILE);

    // Creación de tabla y optimización de índices para rankings
    db.exec(`
      CREATE TABLE IF NOT EXISTS scores (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        score INTEGER NOT NULL,
        level INTEGER NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_scores_ranking ON scores (score DESC, id ASC);
    `);

    // Migración / Sembrado inicial si la tabla está vacía y existe scores.json
    const countStmt = db.prepare('SELECT COUNT(*) as count FROM scores');
    const rowCount = countStmt.get().count;

    if (rowCount === 0 && fs.existsSync(LEGACY_SCORES_FILE)) {
      try {
        const rawLegacy = fs.readFileSync(LEGACY_SCORES_FILE, 'utf-8');
        const legacyScores = JSON.parse(rawLegacy);
        if (Array.isArray(legacyScores) && legacyScores.length > 0) {
          const insertStmt = db.prepare('INSERT INTO scores (name, score, level, created_at) VALUES (?, ?, ?, ?)');
          for (const item of legacyScores) {
            insertStmt.run(
              item.name || 'ANON_SOLDIER',
              parseInt(item.score, 10) || 0,
              parseInt(item.level, 10) || 1,
              item.date || new Date().toISOString()
            );
          }
          console.log(`[Database SQLite] Migrados ${legacyScores.length} récords históricos a scores.db.`);
        }
      } catch (migrateErr) {
        console.warn('[Database SQLite] Advertencia en migración inicial:', migrateErr.message);
      }
    }

    console.log(`[Database SQLite] Conexión establecida exitosamente en ${DB_FILE}`);
  } catch (err) {
    console.error('[Database SQLite] Error crítico inicializando base de datos:', err);
    throw err;
  }
}

// =========================================================================
// RUTAS DE LA API RESTful
// =========================================================================

// GET /api/scores - Obtener Top 10 puntuaciones reales desde la Base de Datos
app.get('/api/scores', (req, res) => {
  try {
    const queryStmt = db.prepare(`
      SELECT id, name, score, level, created_at AS date 
      FROM scores 
      ORDER BY score DESC, id ASC 
      LIMIT 10
    `);
    const topScores = queryStmt.all();

    return res.status(200).json({
      success: true,
      data: topScores
    });
  } catch (error) {
    console.error('Error al consultar puntuaciones en SQLite:', error);
    return res.status(500).json({
      success: false,
      error: 'Error interno del servidor al consultar la base de datos de récords.'
    });
  }
});

// POST /api/scores - Guardar nueva puntuación en la Base de Datos con validación estricta
app.post('/api/scores', (req, res) => {
  try {
    const { name, score, level } = req.body;

    // Validaciones estrictas de entrada
    if (!name || typeof name !== 'string' || name.trim().length === 0) {
      return res.status(400).json({
        success: false,
        error: 'El nombre del agente es obligatorio y no puede estar vacío.'
      });
    }

    const sanitizedName = name.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 15);
    if (sanitizedName.length === 0) {
      return res.status(400).json({
        success: false,
        error: 'El nombre contiene caracteres inválidos. Utilice letras, números o guiones.'
      });
    }

    const parsedScore = parseInt(score, 10);
    if (isNaN(parsedScore) || parsedScore < 0) {
      return res.status(400).json({
        success: false,
        error: 'La puntuación debe ser un número entero válido mayor o igual a 0.'
      });
    }

    const parsedLevel = parseInt(level, 10);
    if (isNaN(parsedLevel) || parsedLevel < 1 || parsedLevel > 4) {
      return res.status(400).json({
        success: false,
        error: 'El sector militar alcanzado debe estar entre 1 y 4.'
      });
    }

    const createdAt = new Date().toISOString();

    // Inserción en Base de Datos Real SQLite
    const insertStmt = db.prepare(`
      INSERT INTO scores (name, score, level, created_at) 
      VALUES (?, ?, ?, ?)
    `);
    const info = insertStmt.run(sanitizedName, parsedScore, parsedLevel, createdAt);

    // Calcular posición real en el ranking mundial
    const rankStmt = db.prepare('SELECT COUNT(*) as rank FROM scores WHERE score > ?');
    const rank = (rankStmt.get(parsedScore).rank || 0) + 1;

    const newRecord = {
      id: Number(info.lastInsertRowid),
      name: sanitizedName,
      score: parsedScore,
      level: parsedLevel,
      date: createdAt,
      rank: rank
    };

    console.log(`[Database SQLite] Nuevo récord registrado: ${sanitizedName} - ${parsedScore} pts (Rango #${rank})`);

    return res.status(201).json({
      success: true,
      message: 'Puntuación guardada exitosamente en la base de datos.',
      data: newRecord,
      rank: rank
    });
  } catch (error) {
    console.error('Error al insertar puntuación en SQLite:', error);
    return res.status(500).json({
      success: false,
      error: 'Error interno del servidor al persistir el récord en la base de datos.'
    });
  }
});

// Inicializar BD y levantar servidor
try {
  initDatabase();
  app.listen(PORT, () => {
    console.log(`=======================================================`);
    console.log(`[Cyber Commando 2D Server] Operativo en http://localhost:${PORT}`);
    console.log(`[Motor de Base de Datos] SQLite Real conectado (data/scores.db)`);
    console.log(`=======================================================`);
  });
} catch (startupErr) {
  console.error('Fallo fatal al iniciar el servidor:', startupErr);
  process.exit(1);
}
