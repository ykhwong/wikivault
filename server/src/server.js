const app = require('./app');
const { serverLogger } = require('./config/logger');
const { initTranslateEventStore } = require('./services/translateEventStore');
const { initCiteEventStore } = require('./services/citeEventStore');

// Start server
const PORT = parseInt(process.env.PORT, 10) || 3000;
app.listen(PORT, () => {
  serverLogger.info(`Server running on port ${PORT}`);
});

// Prepare the event tables; does not block or stop the server if the DB is down
initTranslateEventStore();
initCiteEventStore();
