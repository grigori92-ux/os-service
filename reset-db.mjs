import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';

const db = new DatabaseSync(path.join(process.cwd(), 'data', 'os.db'));
db.exec('DELETE FROM bookings; DELETE FROM history;');
const n = db.prepare('SELECT COUNT(*) AS c FROM bookings').get().c;
console.log('база очищена, заявок:', n);
