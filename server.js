const express = require('express');
const cors    = require('cors');
const path    = require('path');

const { init, dbEvents } = require('./database');
const backup             = require('./backup');

async function main() {
  // 1. Init Google Drive backup (if configured)
  await backup.init();

  // 2. Restore DB from Drive if local is empty/missing
  await backup.restoreIfNeeded();

  // 3. Init database (creates schema + seeds admin)
  await init();

  // 4. Wire up auto-backup: every time DB is saved, schedule a Drive upload
  dbEvents.on('saved', () => backup.scheduleBackup());

  // 5. Load routes AFTER DB is ready
  const authRoutes        = require('./routes/auth');
  const transactionRoutes = require('./routes/transactions');
  const adminRoutes       = require('./routes/admin');

  const app  = express();
  const PORT = process.env.PORT || 3000;

  app.use(cors());
  app.use(express.json());
  app.use(express.static(path.join(__dirname, 'public')));

  app.use('/api/auth',         authRoutes);
  app.use('/api/transactions', transactionRoutes);
  app.use('/api/admin',        adminRoutes);

  app.use((err, req, res, next) => {
    console.error(err.stack);
    res.status(500).json({ error: 'Internal server error' });
  });

  // SPA fallback
  app.get('*', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
  });

  app.listen(PORT, () => {
    console.log(`\n🚀  Financial Tracker running at http://localhost:${PORT}\n`);
  });
}

main().catch(err => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
