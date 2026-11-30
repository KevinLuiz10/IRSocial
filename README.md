# IRSocial

Plataforma de orientação sobre destinação do Imposto de Renda e transparência dos dados oficiais da Receita Federal.

## Região Sul

A página **Transparência** permite selecionar **Paraná (PR)**, **Santa Catarina (SC)**, **Rio Grande do Sul (RS)** ou **Região Sul**.

- **PR, SC e RS:** mapa por município, valores, indicadores e histórico por ano.
- **Região Sul:** mapa dividido em **apenas três estados**, com um total oficial para cada UF; não exibe os municípios na visão regional.
- **Dados:** relatórios oficiais da Receita Federal, com sincronização por UF e ano. Se a soma municipal divergir do TOTAL, a importação só é aceita após confirmação no consolidado oficial por UF; a divergência fica registrada para auditoria.
- **Malhas:** limites geográficos do IBGE; as malhas de SC, RS e Região Sul são geradas durante o build, com consulta alternativa pela API.

## Executar com Docker

É necessário ter Docker Desktop com Docker Compose.

No PowerShell, dentro da pasta do projeto:

```powershell
Copy-Item .env.example .env
notepad .env
docker compose up --build -d
```

O arquivo `.env` contém as credenciais locais e **não deve ser enviado ao Git**. A senha do `.env.example` é apenas um exemplo de desenvolvimento: troque-a antes de publicar. Se já existe um volume de banco, **use as credenciais originais** e não apague o volume.

Opcionalmente, no Windows, `INICIAR-WINDOWS.ps1` cria o `.env` se ele não existir e inicia os serviços. Acesse http://localhost:8080/transparencia (ou a porta definida em `APP_PORT`).

O servidor inicia após aplicar as migrações. A coleta da Receita é feita separadamente pelo serviço `receita-sync` e pode continuar mesmo com o site disponível.

## Verificar os relatórios

```powershell
docker compose ps
docker compose logs --tail=100 receita-sync
docker compose exec app node scripts/diagnosticar-receita.js --uf RS
```

Importação manual, se necessário (exemplo: RS de 2024 a 2026):

```powershell
docker compose exec app node scripts/atualizar-receita.js --uf RS --de 2024 --ate 2026
```

A consulta dos anos importados também está disponível em `http://localhost:8080/api/repasses/anos?uf=RS`.

**Atenção:** `docker compose down -v` remove os dados persistidos do PostgreSQL. Não utilize esse comando para atualizar o projeto.

## Desenvolvimento e testes

```powershell
cd backend
npm ci
npm test
```

O frontend está em `frontend/` (React + Vite) e o backend em `backend/` (Node.js + Express); o PostgreSQL utiliza o diretório `db/`. Migrações já aplicadas **não devem ser editadas**: novas alterações de esquema devem usar um novo arquivo em `db/migrations/`.

Protótipo original: [Figma — IRSocial](https://www.figma.com/proto/AcARIZRTr1bEu4GqFGwKxh/prototipo-IRSocial---alta-fidelidade?node-id=1-2&t=JBbEJcjzbufOah4T-1&scaling=min-zoom&content-scaling=fixed&page-id=0%3A1).
