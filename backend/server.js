const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '.env') });

// Fail-fast if JWT_SECRET is missing or weak
require('./utils/jwt').getJwtSecret();

const supabase = require('./config/supabase');
const { supabaseAdmin } = require('./config/supabase');

// Redis Initialization (Commented out for testing)
// require('./config/redis');


const errorHandler = require('./middleware/errorHandler');


// Route Imports
const authRoutes = require('./routes/auth');
const accessRequestRoutes = require('./routes/accessRequestRoutes');
const metadataRoutes = require('./routes/metadataRoutes');
const userRoutes = require('./routes/userRoutes');
const roleRoutes = require('./routes/roleRoutes');
const validationRuleRoutes = require('./routes/validationRuleRoutes');
const objectRoutes = require('./routes/objectRoutes');
const leadScannerRoutes = require('./routes/leadScannerRoutes');
const campaignRoutes = require('./routes/campaignRoutes');
const publicRoutes = require('./routes/publicRoutes');
const companyRoutes = require('./routes/companyRoutes');
const formRoutes = require('./routes/formRoutes');
const dashboardRoutes = require('./routes/dashboardRoutes');
const importRoutes = require('./routes/importRoutes');
const segmentRoutes = require('./routes/segmentRoutes');



const app = express();
const PORT = process.env.PORT || 5000;
const isProduction = process.env.NODE_ENV === 'production';

// Security Headers
app.use(helmet());

// Safe CORS Configuration (never '*' with credentials: true)
const devOrigins = ['http://localhost:3000', 'http://localhost:3001'];
const allowedOrigins = process.env.CLIENT_URL
  ? (isProduction ? [process.env.CLIENT_URL] : [process.env.CLIENT_URL, ...devOrigins])
  : (isProduction ? false : devOrigins);

const defaultCors = cors({
  origin: allowedOrigins,
  credentials: true,
});

const publicCors = cors({
  origin: '*',
  credentials: false,
  methods: ['GET', 'POST', 'OPTIONS'],
  allowedHeaders: ['Content-Type'],
});

// Allow external browser forms to POST to /api/public/* without weakening authenticated CORS
app.use('/api/public', publicCors);
app.use((req, res, next) => {
  if (req.path.startsWith('/api/public')) return next();
  return defaultCors(req, res, next);
});

// Rate Limiters
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many authentication requests. Please try again later.' },
});

const publicLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many requests. Please try again later.' },
});


// Body Parser Middleware
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// Static Assets – email icons and images (publicly accessible for email clients)
app.use('/email-assets', express.static(path.join(__dirname, 'public', 'email-assets')));



// Health Check Endpoints
app.get('/', (req, res) => {
  res.status(200).json({
    status: 'online',
    service: 'FounderCRM Metadata-Driven CRM Platform Engine',
    architecture: 'Clean Metadata Platform Architecture',
    timestamp: new Date().toISOString(),
  });
});


app.get('/health', async (req, res) => {
  const dbClient = supabaseAdmin || supabase;
  try {
    const { error } = await dbClient.from('organization').select('id').limit(1);
    if (error) {
      return res.status(503).json({
        status: 'degraded',
        db: 'disconnected',
        uptime: process.env.UPTIME || process.uptime(),
        timestamp: new Date().toISOString(),
      });
    }
    return res.status(200).json({
      status: 'healthy',
      db: 'connected',
      uptime: process.env.UPTIME || process.uptime(),
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    return res.status(503).json({
      status: 'degraded',
      db: 'disconnected',
      uptime: process.env.UPTIME || process.uptime(),
      timestamp: new Date().toISOString(),
    });
  }
});


// API Routes Mount (public & mixed-auth routes before protected '/' routers)
app.use('/api/public', publicLimiter, publicRoutes);
app.use('/auth/login', authLimiter);
app.use('/auth/register', authLimiter);
app.use('/auth/register-organization', authLimiter);
app.use('/auth/forgot-password', authLimiter);
app.use('/auth/verify-reset-token', authLimiter);
app.use('/auth/verify-invite', authLimiter);
app.use('/auth/complete-invite', authLimiter);
app.use('/auth', authRoutes);
app.use('/', leadScannerRoutes);
app.use('/', accessRequestRoutes);
app.use('/validation-rules', validationRuleRoutes);
app.use('/api/validation-rules', validationRuleRoutes);
app.use('/', companyRoutes);
app.use('/api', companyRoutes);
app.use('/', campaignRoutes);
app.use('/', formRoutes);
app.use('/', segmentRoutes);
app.use('/api', segmentRoutes);
app.use('/', metadataRoutes);
app.use('/users', userRoutes);
app.use('/api/users', userRoutes);
app.use('/objects/users', userRoutes);
app.use('/roles', roleRoutes);
app.use('/api/roles', roleRoutes);
app.use('/', dashboardRoutes);
app.use('/api', dashboardRoutes);
app.use('/', importRoutes);
app.use('/api', importRoutes);
app.use('/', objectRoutes);



// Global Error Handler (must be registered last)
app.use(errorHandler);


const validationRuleService = require('./services/validationRuleService');

// Start Server: resilient listener with background system rule verification
const startServer = async () => {
  const server = app.listen(PORT, () => {
    console.log(`🚀 FounderCRM Metadata Platform Engine running on http://localhost:${PORT}`);
    console.log(`📡 Health Check: http://localhost:${PORT}/health`);
  });

  try {
    await validationRuleService.ensureSystemRules();
    console.log('✅ Platform system validation rules verified.');
  } catch (err) {
    console.warn('⚠️ Warning: System validation rules initialization deferred or failed:', err.message || err);
  }
};

startServer();



