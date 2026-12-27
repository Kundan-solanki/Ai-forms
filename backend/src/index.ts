import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { env } from './config/env.js';
import { isDbConfigured } from './config/db.js';
import authRoutes from './routes/authRoutes.js';
import uploadRoutes from './routes/uploadRoutes.js';
import formsRoutes from './routes/formsRoutes.js';
import entriesRoutes from './routes/entriesRoutes.js';
import settingsRoutes from './routes/settingsRoutes.js';
import dashboardRoutes from './routes/dashboardRoutes.js';
import publicRoutes from './routes/publicRoutes.js';
import aiRoutes from './routes/aiRoutes.js';
import mcpRoutes from './routes/mcpRoutes.js';
import integrationsRoutes from './routes/integrationsRoutes.js';
import analyticsRoutes from './routes/analyticsRoutes.js';
import contactsRoutes from './routes/contactsRoutes.js';
import templatesRoutes from './routes/templatesRoutes.js';
import teamRoutes from './routes/teamRoutes.js';
import publicApiV1Routes from './routes/publicApiV1Routes.js';
import { startBackgroundWorker } from './services/webhookWorker.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';

const app = express();

app.use(helmet());
app.use(
  cors({
    origin: env.CLIENT_URL,
    credentials: true,
  })
);
app.use(cookieParser());
app.use(express.json({ limit: '1mb' }));

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'ai-forms-backend',
    dbConfigured: isDbConfigured(),
  });
});

app.use('/api/auth', authRoutes);
app.use('/api/uploads', uploadRoutes);
app.use('/api/forms', formsRoutes);
app.use('/api/entries', entriesRoutes);
app.use('/api/settings', settingsRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/public', publicRoutes);
app.use('/api/ai', aiRoutes);
app.use('/api/integrations', integrationsRoutes);
app.use('/api/analytics', analyticsRoutes);
app.use('/api/contacts', contactsRoutes);
app.use('/api/templates', templatesRoutes);
app.use('/api/team', teamRoutes);
app.use('/api/v1', publicApiV1Routes);
app.use('/mcp', mcpRoutes);

app.use(notFoundHandler);
app.use(errorHandler);

app.listen(env.PORT, () => {
  console.log(`[AI Forms API] listening on http://localhost:${env.PORT}`);
  startBackgroundWorker();
});
