// Small shared bits: reading a user row and the fun extras everybody can use.
import db from './db/sql.js';

export const getUserRow = (id) => db.prepare('SELECT * FROM users WHERE id = ?').get(id);

export const EXTRAS = {
  postBg: ['royal', 'gold', 'onyx', 'aurora', 'sunset', 'rose'],
  reactions: ['🔥', '💎', '👑', '🚀', '✨', '🥂'],
  stickers: ['👑', '💎', '🔥', '🚀', '🦄', '🎉', '💙', '🌟', '😎', '🥳', '🏆', '🪐'],
};
