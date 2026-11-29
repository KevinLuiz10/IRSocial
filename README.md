# IR Social

Plataforma que orienta contribuintes sobre como destinar parte do Imposto de
Renda aos fundos dos direitos da criança e da pessoa idosa, e apresenta dados
de transparência sobre as destinações aos municípios do Paraná.

## Requisitos

Para a forma recomendada de execução:

- Docker Desktop com Docker Compose v2 (ou Docker Engine e o plugin Compose);
- conexão com a internet na primeira inicialização, para baixar as imagens e
  consultar os dados publicados pela Receita Federal.

Para executar o frontend fora do Docker, instale também Node.js **20.19 ou
superior** (ou **22.12 ou superior**) e npm. Essas versões atendem ao Vite
utilizado neste projeto.

## Opção 1: iniciar o projeto completo com Docker

Abra um terminal na pasta raiz do repositório, onde está este README.

### 1. Configurar o ambiente

No PowerShell:

```powershell
Copy-Item .env.example .env
```

No macOS/Linux:

```bash
cp .env.example .env
```

O arquivo `.env.example` contém valores adequados para desenvolvimento local.
Antes de usar o projeto em uma rede compartilhada ou em produção, troque a
senha padrão (`changeme`) por uma senha segura em `POSTGRES_PASSWORD` e
atualize a mesma senha em `DATABASE_URL`.

As portas padrão são `8080` para o site/API e `5432` para o PostgreSQL. Se
estiverem ocupadas, altere `APP_PORT` e/ou `DB_PORT` no `.env`.

### 2. Construir e iniciar os serviços

```powershell
docker compose up -d --build
```

O Compose inicia:

- **db**: PostgreSQL 16. Na primeira inicialização de um volume vazio, executa
  os arquivos SQL em `db/init/`, em ordem alfabética;
- **app**: constrói o frontend, aplica migrações pendentes, verifica/importa
  os dados oficiais do ano definido por `RECEITA_ANO` (por padrão, 2025) e
  serve o site e a API na porta 8080 do contêiner;
- **receita-sync**: importa anos históricos a partir de
  `RECEITA_ANO_INICIAL` (por padrão, 2021) e verifica novas publicações
  periodicamente enquanto o serviço estiver ativo.

O primeiro início pode levar alguns minutos: além da construção das imagens,
os dados são consultados na Receita Federal. O comando acima roda os
contêineres em segundo plano; acompanhe a inicialização pelos logs:

```powershell
docker compose logs -f app
```

Em outro terminal, acompanhe as importações históricas:

```powershell
docker compose logs -f receita-sync
```

Pressione `Ctrl+C` para sair da visualização dos logs; isso não interrompe os
serviços.

### 3. Acessar e verificar

- Site: <http://localhost:8080/>
- Transparência: <http://localhost:8080/transparencia>
- Estado da API e do banco: <http://localhost:8080/api/status>
- Anos disponíveis: <http://localhost:8080/api/repasses/anos>
- Resumo de 2025: <http://localhost:8080/api/repasses/resumo?ano=2025>

Os dados históricos podem continuar sendo importados depois que o site já
estiver disponível. Atualize a página de transparência para ver os anos que
forem adicionados.

### Comandos Docker úteis

```powershell
# Ver estado dos serviços
docker compose ps

# Ver os logs de todos os serviços
docker compose logs -f

# Reiniciar os serviços
docker compose restart

# Parar e remover os contêineres (mantém os dados do banco)
docker compose down
```

O banco persiste no volume `db_data`. `docker compose down` preserva esse
volume; os scripts de `db/init/` não são executados novamente enquanto ele
existir. **Não use `docker compose down -v` se quiser manter os dados**: a
opção `-v` remove o volume e apaga o banco local.

## Opção 2: desenvolver o frontend com Vite

Use esta opção para ter recarregamento automático do frontend durante o
desenvolvimento. O Docker continua fornecendo o PostgreSQL e o backend, e o
Vite encaminha as chamadas `/api` para o backend na porta 8080.

1. Siga os passos de configuração do `.env` e inicie os serviços:

   ```powershell
   docker compose up -d --build
   ```

2. Em um novo terminal, instale as dependências do frontend:

   ```powershell
   Set-Location frontend
   npm ci
   ```

3. Inicie o servidor de desenvolvimento:

   ```powershell
   npm run dev
   ```

4. Abra a URL exibida pelo Vite, normalmente <http://localhost:5173/>.

Mantenha os serviços Docker ativos enquanto usa o frontend pelo Vite. Para
parar o Vite, pressione `Ctrl+C` no terminal dele. O site compilado pelo Docker
continua acessível em `http://localhost:8080/`.

## Opção 3: executar backend e frontend localmente

Esta opção requer PostgreSQL 16 ou superior instalado e em execução, além de
Node.js e npm. No terminal do PostgreSQL, crie o banco e execute os scripts
iniciais **na ordem indicada**:

```powershell
createdb -U postgres irsocial
psql -U postgres -d irsocial -f db/init/01_schema.sql
psql -U postgres -d irsocial -f db/init/02_seed.sql
psql -U postgres -d irsocial -f db/init/03_carga.sql
psql -U postgres -d irsocial -f db/init/04_views.sql
psql -U postgres -d irsocial -f db/init/05_estatisticas_receita.sql
```

Se o seu PostgreSQL usa outro usuário, ajuste `-U postgres` e use o mesmo
usuário na URL de conexão abaixo. Com o banco pronto, abra um terminal para o
backend:

```powershell
Set-Location backend
npm ci
$env:DATABASE_URL = "postgres://postgres:SUA_SENHA@localhost:5432/irsocial"
npm start
```

O servidor Express fica em `http://localhost:8080`. Na primeira inicialização,
ele aplica as migrações pendentes e tenta consultar/importar os dados de
`RECEITA_ANO` (2025 por padrão). Para desativar a consulta automática, defina
`$env:RECEITA_AUTO_IMPORTAR = "false"` antes de executar `npm start`; a conexão
com o banco e as migrações continuam necessárias.

Em outro terminal, inicie o frontend:

```powershell
Set-Location frontend
npm ci
npm run dev
```

Abra a URL mostrada pelo Vite. A configuração em `frontend/vite.config.js`
encaminha `/api` para `http://localhost:8080`.

Para carregar manualmente um relatório oficial, com o backend parado ou em
outro terminal e `DATABASE_URL` apontando para o banco correto:

```powershell
Set-Location backend
npm run importar:receita -- --ano 2025
```

O importador também aceita um HTML salvo localmente:

```powershell
npm run importar:receita -- --ano 2025 --arquivo C:\caminho\relatorio.html
```

## Testes e verificações

Os comandos abaixo são executados nas respectivas pastas:

```powershell
# Backend
Set-Location backend
npm test

# Frontend
Set-Location ..\frontend
npm run lint
npm run build
```

Com o Docker já em execução, os testes do backend também podem ser rodados
dentro do contêiner:

```powershell
docker compose exec app npm test
```

## Variáveis de ambiente

As configurações usadas pelo Compose estão documentadas em `.env.example`.
Entre as principais:

| Variável | Padrão | Finalidade |
|---|---:|---|
| `POSTGRES_USER` | `irsocial` | Usuário inicial do PostgreSQL no Docker |
| `POSTGRES_PASSWORD` | `changeme` | Senha inicial do PostgreSQL no Docker |
| `POSTGRES_DB` | `irsocial` | Banco inicial do PostgreSQL |
| `DB_PORT` | `5432` | Porta do PostgreSQL publicada no computador |
| `APP_PORT` | `8080` | Porta do site e da API publicada no computador |
| `DATABASE_URL` | `postgres://irsocial:changeme@db:5432/irsocial` | Conexão do backend com o banco; no Docker, o host é `db` |
| `RECEITA_ANO` | `2025` | Ano consultado na inicialização do app |
| `RECEITA_AUTO_IMPORTAR` | `true` | Habilita importações/consultas automáticas da Receita |
| `RECEITA_ANO_INICIAL` | `2021` | Primeiro ano verificado pelo sincronizador |
| `RECEITA_INTERVALO_HORAS` | `24` | Intervalo entre verificações do sincronizador |
| `RECEITA_REVISAR_ANOS` | `2` | Quantidade de anos recentes revalidados |

No Compose, o backend usa o endereço do banco `db`, que é o nome do serviço
Docker. Ao executar o backend diretamente no computador, use `localhost` na
`DATABASE_URL`, como no exemplo da opção 3.

## Solução de problemas

- **A página não abre:** confira `docker compose ps` e os logs com
  `docker compose logs -f app`. Confirme também se a porta definida em
  `APP_PORT` está livre.
- **A API informa erro de conexão com o banco:** verifique se o serviço `db`
  está saudável e se usuário, senha, banco e host em `DATABASE_URL` coincidem.
  Dentro do Docker, o host deve ser `db`; fora dele, normalmente é
  `localhost`.
- **Não aparecem dados de um ano:** confira os logs de `app` e
  `receita-sync`. A importação precisa de acesso à internet e o relatório do
  ano precisa estar publicado. Consulte também `/api/repasses/anos`.
- **Os scripts SQL não rodaram novamente:** eles só são executados
  automaticamente quando o volume do PostgreSQL é criado pela primeira vez.
  Em bancos existentes, o app aplica as migrações versionadas; não apague o
  volume para tentar corrigir sem antes fazer backup.
- **Uma porta já está em uso:** altere `APP_PORT` ou `DB_PORT` no `.env` e
  recrie os serviços com `docker compose up -d`.

## Documentação relacionada

- [Banco de dados](db/README.md)
- [Integração com a Receita Federal](INTEGRACAO_RECEITA_PR.md)
- [Histórico e sincronização automática da Receita](SINCRONIZACAO_HISTORICA_RECEITA.md)
- [Documentação do frontend](frontend/README.md)

## Protótipo

[Abrir o protótipo no Figma](https://www.figma.com/proto/AcARIZRTr1bEu4GqFGwKxh/prototipo-IRSocial---alta-fidelidade?node-id=1-2&t=JBbEJcjzbufOah4T-1&scaling=min-zoom&content-scaling=fixed&page-id=0%3A1)
