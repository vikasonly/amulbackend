const app = require('./app');
const { connectDB } = require('./config/database');

const PORT = process.env.PORT || 5000;

app.listen(PORT, () => console.log('Backend on ' + PORT));

connectDB().then(() => console.log('MongoDB connected')).catch(e => {
  console.error('MongoDB connection failed:', e.message);
  console.error('Server is still running; set MONGODB_URI in Render env vars and ensure MongoDB is reachable from Render.');
});
