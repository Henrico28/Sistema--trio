require('dotenv').config();
const path = require('path');
const express = require('express');
const session = require('express-session');
const bcrypt = require('bcryptjs');
const mysql = require('mysql2/promise');

const app = express();
const PORT = process.env.PORT || 3000;
const TIPOS = ['Prova', 'Trabalho', 'Outra'];

const pool = mysql.createPool({
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT) || 3306,
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'agenda_escolar',
  dateStrings: true, // DATE volta como "AAAA-MM-DD", sem problemas de fuso
  waitForConnections: true,
  connectionLimit: 10
});

if (!process.env.SESSION_SECRET) {
  console.warn('Aviso: defina SESSION_SECRET no arquivo .env.');
}
app.use(express.json({ limit: '50kb' }));
app.use(session({
  secret: process.env.SESSION_SECRET || 'segredo-apenas-para-testes',
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: 'lax', maxAge: 2 * 60 * 60 * 1000 }
}));
app.use('/api', (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

// ---------- utilidades ----------
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const texto = (v) => (typeof v === 'string' ? v.trim() : '');

function dataValida(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

function exigeLogin(req, res, next) {
  if (!req.session.alunoId) return res.status(401).json({ erro: 'Faça login para continuar.' });
  next();
}

function validarTarefa(body) {
  const titulo = texto(body.titulo);
  const tipo = texto(body.tipo);
  const data = texto(body.data_entrega);
  const descricao = texto(body.descricao);
  if (!titulo || titulo.length > 120) return { erro: 'Informe um título de até 120 caracteres.' };
  if (!TIPOS.includes(tipo)) return { erro: 'Escolha o tipo: Prova, Trabalho ou Outra.' };
  if (!dataValida(data)) return { erro: 'Informe uma data de entrega válida.' };
  if (descricao.length > 1000) return { erro: 'A descrição pode ter até 1000 caracteres.' };
  return { valores: { titulo, tipo, data, descricao: descricao || null, lembrete: body.lembrete === true ? 1 : 0 } };
}

function formatar(t, email) {
  return {
    id: t.id, titulo: t.titulo, tipo: t.tipo, data_entrega: t.data_entrega,
    descricao: t.descricao || '', lembrete: !!t.lembrete,
    // RN06: lembrete simulado - apenas a prévia, nenhum e-mail é enviado
    previa: t.lembrete ? { destinatario: email, titulo: t.titulo, data: t.data_entrega } : null
  };
}

// ---------- autenticação (RN01 e RN02) ----------
app.post('/api/cadastro', async (req, res) => {
  const nome = texto(req.body.nome);
  const email = texto(req.body.email).toLowerCase();
  const senha = typeof req.body.senha === 'string' ? req.body.senha : '';
  if (!nome || !email || !senha) return res.status(400).json({ erro: 'Preencha nome, e-mail e senha.' });
  if (nome.length > 100 || email.length > 150 || !EMAIL_RE.test(email)) return res.status(400).json({ erro: 'Informe um nome e um e-mail válidos.' });
  if (senha.length < 6 || senha.length > 72) return res.status(400).json({ erro: 'A senha deve ter de 6 a 72 caracteres.' });
  try {
    const [ja] = await pool.query('SELECT id FROM alunos WHERE email = ?', [email]);
    if (ja.length) return res.status(409).json({ erro: 'Este e-mail já está cadastrado.' });
    const hash = await bcrypt.hash(senha, 10);
    await pool.query('INSERT INTO alunos (nome, email, senha_hash) VALUES (?, ?, ?)', [nome, email, hash]);
    res.status(201).json({ mensagem: 'Conta criada com sucesso! Faça login.' });
  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY') return res.status(409).json({ erro: 'Este e-mail já está cadastrado.' });
    console.error(e);
    res.status(500).json({ erro: 'Erro no servidor. Tente novamente.' });
  }
});

app.post('/api/login', async (req, res) => {
  const email = texto(req.body.email).toLowerCase();
  const senha = typeof req.body.senha === 'string' ? req.body.senha : '';
  if (!email || !senha) return res.status(400).json({ erro: 'Informe e-mail e senha.' });
  try {
    const [rows] = await pool.query('SELECT id, nome, email, senha_hash FROM alunos WHERE email = ?', [email]);
    const aluno = rows[0];
    if (!aluno || !(await bcrypt.compare(senha, aluno.senha_hash))) {
      return res.status(401).json({ erro: 'E-mail ou senha incorretos.' });
    }
    req.session.regenerate((err) => {
      if (err) return res.status(500).json({ erro: 'Erro no servidor. Tente novamente.' });
      req.session.alunoId = aluno.id;
      req.session.email = aluno.email;
      req.session.nome = aluno.nome;
      res.json({ nome: aluno.nome });
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ erro: 'Erro no servidor. Tente novamente.' });
  }
});

app.post('/api/logout', (req, res) => {
  req.session.destroy(() => { res.clearCookie('connect.sid'); res.json({ mensagem: 'Sessão encerrada.' }); });
});

app.get('/api/me', exigeLogin, (req, res) => res.json({ nome: req.session.nome, email: req.session.email }));

// ---------- tarefas (RN03, RN04, RN05, RN06) ----------
// Todas as consultas filtram por aluno_id da SESSÃO, nunca por um id enviado pelo navegador.
app.get('/api/tarefas', exigeLogin, async (req, res) => {
  try {
    const [rows] = await pool.query(
      'SELECT id, titulo, tipo, data_entrega, descricao, lembrete FROM tarefas WHERE aluno_id = ? ORDER BY data_entrega ASC, id ASC',
      [req.session.alunoId]);
    res.json(rows.map((t) => formatar(t, req.session.email)));
  } catch (e) { console.error(e); res.status(500).json({ erro: 'Erro ao consultar as tarefas.' }); }
});

app.post('/api/tarefas', exigeLogin, async (req, res) => {
  const { erro, valores: v } = validarTarefa(req.body);
  if (erro) return res.status(400).json({ erro });
  try {
    const [r] = await pool.query(
      'INSERT INTO tarefas (aluno_id, titulo, tipo, data_entrega, descricao, lembrete) VALUES (?, ?, ?, ?, ?, ?)',
      [req.session.alunoId, v.titulo, v.tipo, v.data, v.descricao, v.lembrete]);
    res.status(201).json({ id: r.insertId });
  } catch (e) { console.error(e); res.status(500).json({ erro: 'Erro ao salvar a tarefa.' }); }
});

app.put('/api/tarefas/:id', exigeLogin, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ erro: 'Tarefa inválida.' });
  const { erro, valores: v } = validarTarefa(req.body);
  if (erro) return res.status(400).json({ erro });
  try {
    const [dono] = await pool.query('SELECT id FROM tarefas WHERE id = ? AND aluno_id = ?', [id, req.session.alunoId]);
    if (!dono.length) return res.status(404).json({ erro: 'Tarefa não encontrada.' });
    await pool.query(
      'UPDATE tarefas SET titulo = ?, tipo = ?, data_entrega = ?, descricao = ?, lembrete = ? WHERE id = ? AND aluno_id = ?',
      [v.titulo, v.tipo, v.data, v.descricao, v.lembrete, id, req.session.alunoId]);
    res.json({ mensagem: 'Tarefa atualizada.' });
  } catch (e) { console.error(e); res.status(500).json({ erro: 'Erro ao atualizar a tarefa.' }); }
});

app.delete('/api/tarefas/:id', exigeLogin, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ erro: 'Tarefa inválida.' });
  try {
    const [dono] = await pool.query('SELECT id FROM tarefas WHERE id = ? AND aluno_id = ?', [id, req.session.alunoId]);
    if (!dono.length) return res.status(404).json({ erro: 'Tarefa não encontrada.' });
    await pool.query('DELETE FROM tarefas WHERE id = ? AND aluno_id = ?', [id, req.session.alunoId]);
    res.json({ mensagem: 'Tarefa excluída.' });
  } catch (e) { console.error(e); res.status(500).json({ erro: 'Erro ao excluir a tarefa.' }); }
});

// ---------- páginas ----------
// A agenda fica fora da pasta pública: só é entregue a quem tem sessão.
app.get('/agenda', (req, res) => {
  if (!req.session.alunoId) return res.redirect('/');
  res.set('Cache-Control', 'no-store');
  res.sendFile(path.join(__dirname, 'views', 'agenda.html'));
});
app.use(express.static(path.join(__dirname, 'public')));

pool.query('SELECT 1').then(() => {
  console.log('MySQL conectado.');
  app.listen(PORT, () => console.log(`Agenda Escolar em http://localhost:${PORT}`));
}).catch((e) => {
  console.error('Não foi possível conectar ao MySQL. Confira o arquivo .env.\n', e.message);
  process.exit(1);
});
