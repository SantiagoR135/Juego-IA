"""
Cyber Commando 2D - Servidor Python Fallback con Base de Datos SQLite Real.
Permite ejecutar el juego tanto con Node.js como con Python con la misma base de datos.
"""
import os
import json
import sqlite3
from datetime import datetime
from http.server import HTTPServer, SimpleHTTPRequestHandler

PORT = 3000
DATA_DIR = os.path.join(os.path.dirname(__file__), 'data')
DB_FILE = os.path.join(DATA_DIR, 'scores.db')
PUBLIC_DIR = os.path.join(os.path.dirname(__file__), 'public')

def init_db():
    os.makedirs(DATA_DIR, exist_ok=True)
    with sqlite3.connect(DB_FILE) as conn:
        cursor = conn.cursor()
        cursor.execute('''
            CREATE TABLE IF NOT EXISTS scores (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                score INTEGER NOT NULL,
                level INTEGER NOT NULL,
                created_at TEXT NOT NULL
            )
        ''')
        cursor.execute('CREATE INDEX IF NOT EXISTS idx_scores_ranking ON scores (score DESC, id ASC)')
        conn.commit()

class GameRequestHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=PUBLIC_DIR, **kwargs)

    def do_GET(self):
        if self.path == '/api/scores' or self.path.startswith('/api/scores?'):
            try:
                with sqlite3.connect(DB_FILE) as conn:
                    conn.row_factory = sqlite3.Row
                    cursor = conn.cursor()
                    cursor.execute('''
                        SELECT id, name, score, level, created_at AS date 
                        FROM scores 
                        ORDER BY score DESC, id ASC 
                        LIMIT 10
                    ''')
                    rows = [dict(row) for row in cursor.fetchall()]

                self.send_response(200)
                self.send_header('Content-Type', 'application/json; charset=utf-8')
                self.send_header('Access-Control-Allow-Origin', '*')
                self.end_headers()
                response = json.dumps({'success': True, 'data': rows})
                self.wfile.write(response.encode('utf-8'))
            except Exception as e:
                self.send_response(500)
                self.send_header('Content-Type', 'application/json; charset=utf-8')
                self.end_headers()
                self.wfile.write(json.dumps({'success': False, 'error': str(e)}).encode('utf-8'))
        else:
            super().do_GET()

    def do_POST(self):
        if self.path == '/api/scores':
            try:
                content_length = int(self.headers.get('Content-Length', 0))
                post_body = self.rfile.read(content_length)
                payload = json.loads(post_body.decode('utf-8'))

                name = str(payload.get('name', '')).strip().upper()[:15]
                score = int(payload.get('score', 0))
                level = int(payload.get('level', 1))

                if not name:
                    self.send_response(400)
                    self.send_header('Content-Type', 'application/json; charset=utf-8')
                    self.end_headers()
                    self.wfile.write(json.dumps({'success': False, 'error': 'Nombre inválido'}).encode('utf-8'))
                    return

                created_at = datetime.utcnow().isoformat() + 'Z'

                with sqlite3.connect(DB_FILE) as conn:
                    cursor = conn.cursor()
                    cursor.execute(
                        'INSERT INTO scores (name, score, level, created_at) VALUES (?, ?, ?, ?)',
                        (name, score, level, created_at)
                    )
                    new_id = cursor.lastrowid
                    cursor.execute('SELECT COUNT(*) FROM scores WHERE score > ?', (score,))
                    rank = (cursor.fetchone()[0] or 0) + 1
                    conn.commit()

                self.send_response(201)
                self.send_header('Content-Type', 'application/json; charset=utf-8')
                self.send_header('Access-Control-Allow-Origin', '*')
                self.end_headers()
                response = json.dumps({
                    'success': True,
                    'message': 'Puntuación guardada exitosamente',
                    'data': {
                        'id': new_id,
                        'name': name,
                        'score': score,
                        'level': level,
                        'date': created_at
                    },
                    'rank': rank
                })
                self.wfile.write(response.encode('utf-8'))
            except Exception as e:
                self.send_response(500)
                self.send_header('Content-Type', 'application/json; charset=utf-8')
                self.end_headers()
                self.wfile.write(json.dumps({'success': False, 'error': str(e)}).encode('utf-8'))
        else:
            self.send_response(404)
            self.end_headers()

if __name__ == '__main__':
    init_db()
    server = HTTPServer(('0.0.0.0', PORT), GameRequestHandler)
    print(f"[Cyber Commando 2D Python Server] Corriendo en http://localhost:{PORT}")
    print(f"[Motor de Base de Datos] SQLite Real conectado ({DB_FILE})")
    server.serve_forever()
