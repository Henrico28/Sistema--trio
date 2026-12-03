# Agenda Escolar

Agenda web para alunos (computador e celular) — atividade de Programação Web II, ETEC Desenvolvimento de Sistemas.
Tecnologias: HTML, CSS, JavaScript, Node.js, Express e MySQL.

## Pré-requisitos
- Node.js 18 ou superior
- MySQL 8 (ou MariaDB) em execução

## Como executar
1. **Baixe o projeto** (Code → Download ZIP) e extraia a pasta.
2. **Crie o banco e as tabelas** executando o script SQL:
   ```
   mysql -u root -p < database/schema.sql
   ```
   (ou abra `database/schema.sql` no MySQL Workbench e execute).
3. **Configure a conexão:** copie `.env.example` para `.env` e preencha `DB_USER`, `DB_PASSWORD` e `SESSION_SECRET`.
   O arquivo `.env` não vai para o GitHub (está no `.gitignore`).
4. **Instale as dependências:**
   ```
   npm install
   ```
5. **Inicie o servidor:**
   ```
   npm start
   ```
   Aparecerá "MySQL conectado." e o endereço da agenda.
6. **Abra no navegador:** http://localhost:3000

Para testar no celular, use o IP do computador na mesma rede, por exemplo `http://192.168.0.10:3000`.

## Estrutura
```
server.js            servidor Express e API
database/schema.sql  criação do banco e das tabelas
public/              login e cadastro (HTML, CSS, JS)
views/agenda.html    agenda (só entregue a quem fez login)
```

## API
| Método | Rota | Função |
|---|---|---|
| POST | /api/cadastro | cria conta (RN01) |
| POST | /api/login | entra (RN02) |
| POST | /api/logout | sai (RN02) |
| GET/POST | /api/tarefas | lista (ordenada por data) / cria |
| PUT/DELETE | /api/tarefas/:id | edita / exclui tarefa do próprio aluno |

O lembrete (RN06) é simulado: a escolha é salva no MySQL e a prévia é exibida; nenhum e-mail é enviado.
