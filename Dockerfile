# Estágio 1: Construir o Frontend
FROM node:26-alpine AS build-frontend
WORKDIR /app/frontend
COPY frontend/package*.json ./
RUN npm install
COPY frontend/ ./
# Gera as geometrias oficiais de SC, RS e SUL; existe fallback pela API.
COPY backend/scripts/ /app/backend/scripts/
RUN node /app/backend/scripts/gerar-mapas-sul.js --saida /app/frontend/public/mapas || echo "Malhas pendentes, a API tentara busca-las em tempo de execucao"
RUN npm run build

# Estágio 2: Configurar o Backend e Servir
FROM node:26-alpine
WORKDIR /app/backend
COPY backend/package*.json ./
RUN npm install
COPY backend/ ./
# Migracoes SQL tambem devem estar disponiveis para bancos ja existentes.
COPY db/migrations/ /app/db/migrations/

# Copia os arquivos do React compilados (dist) para a pasta public do backend
COPY --from=build-frontend /app/frontend/dist ./public

EXPOSE 8080
# Aplica migracoes antes de iniciar o servidor. Importacoes ficam no receita-sync,
# para uma indisponibilidade da Receita nao deixar o aplicativo unhealthy.
# exec entrega os sinais do Docker diretamente ao processo Node/Express.
CMD ["sh", "-c", "node scripts/preparar-ambiente.js && exec node server.js"]