const express = require('express');
const { Pool } = require('pg');
const path = require('path');
const helmet = require('helmet');
const { rateLimit } = require('express-rate-limit');
const { criarRotasRepasses } = require('./routes-repasses');
const { criarRotasMapas } = require('./routes-mapas');

const app = express();
// Porta fixa: precisa coincidir com o EXPOSE do Dockerfile, o mapeamento do
// docker-compose.yml, o healthcheck e o proxy do Vite (frontend/vite.config.js).
const port = 8080;

// Cabeçalhos de segurança (CSP, anti-clickjacking, nosniff) e remoção do X-Powered-By.
// O CSP libera apenas as fontes do Google usadas no index.html. Sem forçar HTTPS,
// pois o site também é acessado via http://localhost:8080 no Docker.
app.use(helmet({
    contentSecurityPolicy: {
        directives: {
            styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
            fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
            upgradeInsecureRequests: null,
        },
    },
    strictTransportSecurity: { maxAge: 31536000, includeSubDomains: false },
}));

// Conexão com o PostgreSQL via variável de ambiente.
// Um único pool é compartilhado por todas as rotas (repassado a criarRotasRepasses).
const pool = new Pool({
    connectionString: process.env.DATABASE_URL
});

// Limita requisições por IP na API para proteger o banco contra abuso.
// O valor é folgado: a navegação normal faz poucas chamadas por página.
app.use('/api', rateLimit({
    windowMs: 60 * 1000,
    limit: 300,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { erro: 'Muitas requisições em pouco tempo. Aguarde um minuto e tente novamente.' },
}));

// Rota de teste da API consultando o banco
app.get('/api/status', async (req, res) => {
    try {
        const result = await pool.query('SELECT NOW() as time');
        res.json({ status: 'API e Banco conectados!', db_time: result.rows[0].time });
    } catch (err) {
        res.status(500).json({ error: 'Erro no banco', details: err.message });
    }
});

// Rotas oficiais de repasses (antes do fallback HTML do React).
app.use('/api', criarRotasRepasses(pool));
app.use('/api', criarRotasMapas());

// Servir os arquivos estáticos do React (que serão copiados pelo Docker)
app.use(express.static(path.join(__dirname, 'public')));

// Rotas de API inexistentes devem retornar JSON (nunca o HTML do React).
app.use('/api', (req, res) => {
    res.status(404).json({ erro: 'Rota da API não encontrada.' });
});

// Erros da API precisam retornar JSON, inclusive falhas de conexao/migracao.
app.use('/api', (err, req, res, next) => {
    console.error('Erro na API:', err);
    res.status(500).json({ erro: 'Nao foi possivel consultar os dados no banco. Verifique a migracao e a conexao.' });
});

// Em Express 5, usar middleware final em vez do padrao antigo app.get('*').
app.use((req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(port, () => {
    console.log(`Backend rodando na porta ${port}`);
});