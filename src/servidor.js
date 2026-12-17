// Casamento API — serviço separado do Alisson Lira (mesmo padrão da AL Vision).
// O site do casal e a página de venda consomem esta API; ela guarda casais,
// presentes, convidados, presenças e pedidos Pix (sem taxa sobre presentes).
// Node puro, zero dependências. Persistência em arquivo JSON (dados/db.json);
// em produção com muitos casais, trocar por Supabase/PostgreSQL mantendo as rotas.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const RAIZ = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const PORTA = process.env.PORT || 3333;
const ARQUIVO_DB = process.env.CASAMENTO_DB || path.join(RAIZ, 'dados', 'db.json');
const PRECO_SITE = 500; // R$ online, pagamento único (Pix ou cartão via link)

const agora = () => new Date().toISOString();
const id = (p) => p + '-' + crypto.randomBytes(4).toString('hex');
const semAcento = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const slugDe = (a, b) => semAcento(a + ' e ' + b).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || id('casal');
const hash = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');

/* ---------- banco (arquivo JSON com seed demo Ana e Pedro) ---------- */
function seed() {
  return { casais: [{
    slug: 'ana-e-pedro', tokenHash: hash('demo-ana-e-pedro'),
    noiva: 'Ana', noivo: 'Pedro', data: '2027-09-18T16:00:00', cidade: 'Cajazeiras · PB',
    local: 'Espaço Jardim das Flores', endereco: 'Av. das Flores, 123 · Centro',
    modelo: 'classico', fonte: 'classica', foto: '',
    pixChave: 'ana.pedro.demo@exemplo.com', pixNome: 'ANA E PEDRO DEMO', pixCidade: 'CAJAZEIRAS',
    whats: '', email: '', status: 'ativo', // ativo | aguardando-pagamento
    pagamentoSite: { valor: PRECO_SITE, forma: 'pix', status: 'confirmado', criadoEm: agora() },
    criadoEm: agora(),
    presentes: [
      { id: 'jantar', nome: 'Jantar romântico na lua de mel', categoria: 'Lua de mel', valor: 350, cotas: 10, recebidas: 4, img: '', desc: 'Uma noite especial para celebrar o começo da vida a dois.' },
      { id: 'sofa', nome: 'Sofá da sala nova', categoria: 'Casa nova', valor: 1800, cotas: 18, recebidas: 7, img: '', desc: 'O cantinho dos filmes de domingo.' },
      { id: 'livre', nome: 'Presente livre', categoria: 'Contribuição', valor: 0, cotas: 0, recebidas: 0, img: '', desc: 'Você escolhe o valor. Todo carinho conta.' }
    ],
    convidados: [
      { id: 'cv-mariana', nome: 'Mariana Souza', acompanhantes: ['Rafael Souza'], confirmacao: null },
      { id: 'cv-juliana', nome: 'Juliana Almeida', acompanhantes: ['Marcos Almeida', 'Lia Almeida'], confirmacao: null }
    ],
    pedidos: []
  }] };
}
function carregar() {
  try { return JSON.parse(fs.readFileSync(ARQUIVO_DB, 'utf8')); }
  catch { const d = seed(); salvar(d); return d; }
}
function salvar(db) {
  fs.mkdirSync(path.dirname(ARQUIVO_DB), { recursive: true });
  fs.writeFileSync(ARQUIVO_DB, JSON.stringify(db, null, 2));
}
let db = carregar();
const casalDe = (slug) => db.casais.find(c => c.slug === slug);

/* ---------- Pix copia-e-cola (BR Code estático, sem taxa) ---------- */
export function pixPayload(chave, nome, cidade, valor, txid) {
  const f = (i, v) => i + String(v.length).padStart(2, '0') + v;
  let p = f('00', '01') + f('26', f('00', 'br.gov.bcb.pix') + f('01', chave)) + f('52', '0000') + f('53', '986');
  if (valor > 0) p += f('54', Number(valor).toFixed(2));
  p += f('58', 'BR') + f('59', String(nome).slice(0, 25).toUpperCase()) + f('60', String(cidade).slice(0, 15).toUpperCase())
     + f('62', f('05', String(txid || '***').replace(/[^A-Za-z0-9]/g, '').slice(0, 25) || '***')) + '6304';
  let crc = 0xFFFF;
  for (let i = 0; i < p.length; i++) { crc ^= p.charCodeAt(i) << 8; for (let j = 0; j < 8; j++) crc = (crc & 0x8000) ? ((crc << 1) ^ 0x1021) : (crc << 1); crc &= 0xFFFF; }
  return p + crc.toString(16).toUpperCase().padStart(4, '0');
}

/* ---------- visões públicas/privadas ---------- */
const presentePublico = (p) => ({ ...p, valorCota: p.cotas > 0 ? +(p.valor / p.cotas).toFixed(2) : null,
  restantes: p.cotas > 0 ? Math.max(0, p.cotas - p.recebidas) : null });
const casalPublico = (c) => ({ slug: c.slug, noiva: c.noiva, noivo: c.noivo, data: c.data, cidade: c.cidade,
  local: c.local, endereco: c.endereco, modelo: c.modelo, fonte: c.fonte, foto: c.foto, status: c.status,
  pixChave: c.pixChave, presentes: c.presentes.map(presentePublico) });
const casalPrivado = (c) => ({ ...casalPublico(c), whats: c.whats, email: c.email, pixNome: c.pixNome,
  pixCidade: c.pixCidade, pagamentoSite: c.pagamentoSite, convidados: c.convidados, pedidos: c.pedidos,
  resumo: { recebidoConfirmado: c.pedidos.filter(p => p.status === 'confirmado').reduce((s, p) => s + p.total, 0),
    presencas: c.convidados.filter(v => v.confirmacao?.presenca === 'sim').length,
    aguardando: c.pedidos.filter(p => p.status === 'aguardando').length } });

/* ---------- HTTP ---------- */
function enviar(res, codigo, obj) {
  const corpo = JSON.stringify(obj);
  res.writeHead(codigo, { 'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS' });
  res.end(corpo);
}
const erro = (res, codigo, msg) => enviar(res, codigo, { erro: msg });
function lerCorpo(req) {
  return new Promise((ok, falha) => {
    let dados = ''; req.on('data', d => { dados += d; if (dados.length > 2e6) falha(new Error('corpo grande')); });
    req.on('end', () => { try { ok(dados ? JSON.parse(dados) : {}); } catch { falha(new Error('JSON inválido')); } });
  });
}
const autorizado = (req, c) => {
  const t = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  return t && c && hash(t) === c.tokenHash;
};

export const servidor = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const partes = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
  const metodo = req.method;
  if (metodo === 'OPTIONS') return enviar(res, 204, {});
  try {
    // Página de teste que consome a API (mesmo espírito do painel AL Vision)
    if (metodo === 'GET' && (url.pathname === '/' || url.pathname === '/painel')) {
      const html = fs.readFileSync(path.join(RAIZ, 'public', 'index.html'), 'utf8');
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return res.end(html);
    }
    if (metodo === 'GET' && url.pathname === '/cliente.js') {
      const js = fs.readFileSync(path.join(RAIZ, 'public', 'cliente.js'), 'utf8');
      res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Access-Control-Allow-Origin': '*' }); return res.end(js);
    }
    if (metodo === 'GET' && url.pathname === '/saude') return enviar(res, 200, { ok: true, servico: 'casamento-api', casais: db.casais.length });
    if (metodo === 'GET' && url.pathname === '/api') return enviar(res, 200, {
      servico: 'Casamento API — Alisson Lira', precoSiteOnline: PRECO_SITE, taxaPresentes: 0,
      rotas: ['GET /saude', 'GET /casais', 'POST /casais', 'GET /casais/:slug', 'PATCH /casais/:slug (token)',
        'GET|POST /casais/:slug/presentes', 'PUT|DELETE /casais/:slug/presentes/:id (token)',
        'GET|POST /casais/:slug/convidados (token) · GET .../convidados/buscar?nome= (público)',
        'POST /casais/:slug/presencas', 'POST /casais/:slug/pedidos',
        'POST /casais/:slug/pedidos/:id/confirmar-pagamento (token/webhook)',
        'POST /casais/:slug/pagamento-site', 'GET /casais/:slug/painel (token)'] });

    if (partes[0] !== 'casais') return erro(res, 404, 'rota não encontrada');

    /* /casais */
    if (partes.length === 1) {
      if (metodo === 'GET') return enviar(res, 200, db.casais.map(c => ({ slug: c.slug, noiva: c.noiva, noivo: c.noivo, data: c.data, cidade: c.cidade, status: c.status })));
      if (metodo === 'POST') {
        const b = await lerCorpo(req);
        if (!b.noiva || !b.noivo) return erro(res, 400, 'informe noiva e noivo');
        let slug = b.slug ? semAcento(b.slug).replace(/[^a-z0-9]+/g, '-') : slugDe(b.noiva, b.noivo);
        if (casalDe(slug)) slug += '-' + crypto.randomBytes(2).toString('hex');
        const token = crypto.randomBytes(18).toString('hex');
        const c = { slug, tokenHash: hash(token), noiva: b.noiva, noivo: b.noivo, data: b.data || '', cidade: b.cidade || '',
          local: b.local || '', endereco: b.endereco || '', modelo: b.modelo || 'classico', fonte: b.fonte || 'classica',
          foto: b.foto || '', pixChave: b.pixChave || '', pixNome: b.pixNome || '', pixCidade: b.pixCidade || '',
          whats: b.whats || '', email: b.email || '', status: 'aguardando-pagamento',
          pagamentoSite: { valor: PRECO_SITE, forma: b.formaPagamento || 'pix', status: 'aguardando', criadoEm: agora() },
          criadoEm: agora(), presentes: [], convidados: [], pedidos: [] };
        db.casais.push(c); salvar(db);
        // token só aparece aqui: é a chave do painel do casal, guardar com cuidado
        return enviar(res, 201, { ...casalPrivado(c), token, precoSite: PRECO_SITE,
          proximoPasso: 'Pagar o site (POST /casais/' + slug + '/pagamento-site) e montar presentes/convidados com o token.' });
      }
      return erro(res, 405, 'método não permitido');
    }

    const c = casalDe(partes[1]);
    if (!c) return erro(res, 404, 'casal não encontrado');
    const recurso = partes[2];

    if (!recurso) {
      if (metodo === 'GET') return enviar(res, 200, casalPublico(c));
      if (metodo === 'PATCH' || metodo === 'PUT') {
        if (!autorizado(req, c)) return erro(res, 401, 'token do casal inválido');
        const b = await lerCorpo(req);
        for (const k of ['noiva','noivo','data','cidade','local','endereco','modelo','fonte','foto','pixChave','pixNome','pixCidade','whats','email'])
          if (b[k] !== undefined) c[k] = b[k];
        salvar(db); return enviar(res, 200, casalPrivado(c));
      }
      return erro(res, 405, 'método não permitido');
    }

    if (recurso === 'painel' && metodo === 'GET') {
      if (!autorizado(req, c)) return erro(res, 401, 'token do casal inválido');
      return enviar(res, 200, casalPrivado(c));
    }

    /* pagamento do site (R$ 500 online) — fechamento real via Pix/maquininha;
       aqui registra e ativa. Confirmação automática entra com gateway/webhook. */
    if (recurso === 'pagamento-site' && metodo === 'POST') {
      const b = await lerCorpo(req);
      c.pagamentoSite = { valor: PRECO_SITE, forma: b.forma || 'pix',
        status: b.confirmado ? 'confirmado' : 'aguardando', criadoEm: agora() };
      if (b.confirmado) c.status = 'ativo';
      salvar(db);
      return enviar(res, 200, { slug: c.slug, status: c.status, pagamentoSite: c.pagamentoSite,
        aviso: b.confirmado ? 'Site ativo.' : 'Aguardando confirmação do pagamento com o Alisson (Pix ou link da maquininha).' });
    }

    /* presentes */
    if (recurso === 'presentes') {
      if (metodo === 'GET' && !partes[3]) return enviar(res, 200, c.presentes.map(presentePublico));
      if (!autorizado(req, c)) return erro(res, 401, 'token do casal inválido');
      if (metodo === 'POST') {
        const b = await lerCorpo(req);
        if (!b.nome) return erro(res, 400, 'informe o nome do presente');
        const p = { id: id('p'), nome: b.nome, categoria: b.categoria || 'Presentes', valor: +b.valor || 0,
          cotas: +b.cotas || 0, recebidas: 0, img: b.img || '', desc: b.desc || '' };
        c.presentes.push(p); salvar(db); return enviar(res, 201, presentePublico(p));
      }
      const p = c.presentes.find(x => x.id === partes[3]);
      if (!p) return erro(res, 404, 'presente não encontrado');
      if (metodo === 'PUT' || metodo === 'PATCH') {
        const b = await lerCorpo(req);
        for (const k of ['nome','categoria','img','desc']) if (b[k] !== undefined) p[k] = b[k];
        if (b.valor !== undefined) p.valor = +b.valor || 0;
        if (b.cotas !== undefined) p.cotas = +b.cotas || 0;
        salvar(db); return enviar(res, 200, presentePublico(p));
      }
      if (metodo === 'DELETE') { c.presentes = c.presentes.filter(x => x.id !== p.id); salvar(db); return enviar(res, 200, { ok: true }); }
      return erro(res, 405, 'método não permitido');
    }

    /* convidados — lista fechada pelos noivos, acompanhantes nomeados */
    if (recurso === 'convidados') {
      if (metodo === 'GET' && partes[3] === 'buscar') {
        const q = semAcento(url.searchParams.get('nome'));
        if (q.length < 3) return erro(res, 400, 'digite ao menos 3 letras do nome');
        const achados = c.convidados.filter(v => [v.nome, ...(v.acompanhantes || [])].some(n => semAcento(n).includes(q)));
        return enviar(res, 200, achados.map(v => ({ id: v.id, nome: v.nome, acompanhantes: v.acompanhantes })));
      }
      if (!autorizado(req, c)) return erro(res, 401, 'token do casal inválido');
      if (metodo === 'GET') return enviar(res, 200, c.convidados);
      if (metodo === 'POST') {
        const b = await lerCorpo(req);
        if (!b.nome) return erro(res, 400, 'informe o nome do convidado');
        const v = { id: id('cv'), nome: b.nome, acompanhantes: Array.isArray(b.acompanhantes) ? b.acompanhantes : [], confirmacao: null };
        c.convidados.push(v); salvar(db); return enviar(res, 201, v);
      }
      const v = c.convidados.find(x => x.id === partes[3]);
      if (!v) return erro(res, 404, 'convidado não encontrado');
      if (metodo === 'PUT' || metodo === 'PATCH') {
        const b = await lerCorpo(req);
        if (b.nome) v.nome = b.nome;
        if (Array.isArray(b.acompanhantes)) v.acompanhantes = b.acompanhantes;
        salvar(db); return enviar(res, 200, v);
      }
      if (metodo === 'DELETE') { c.convidados = c.convidados.filter(x => x.id !== v.id); salvar(db); return enviar(res, 200, { ok: true }); }
      return erro(res, 405, 'método não permitido');
    }

    /* presença — só confirma entre os nomes do convite */
    if (recurso === 'presencas' && metodo === 'POST') {
      const b = await lerCorpo(req);
      const v = c.convidados.find(x => x.id === b.conviteId);
      if (!v) return erro(res, 404, 'convite não encontrado — confira o nome como está no convite');
      const nomes = [v.nome, ...(v.acompanhantes || [])];
      const quemVai = (b.quemVai || []).filter(n => nomes.includes(n));
      v.confirmacao = { presenca: b.presenca === 'nao' ? 'nao' : 'sim', quemVai, atualizadoEm: agora() };
      salvar(db); return enviar(res, 200, { ok: true, convite: v.nome, confirmacao: v.confirmacao });
    }

    /* pedidos de presente + Pix direto aos noivos, taxa zero */
    if (recurso === 'pedidos') {
      if (metodo === 'POST' && !partes[3]) {
        const b = await lerCorpo(req);
        if (!Array.isArray(b.itens) || !b.itens.length) return erro(res, 400, 'informe os itens do presente');
        const itens = [], total = b.itens.reduce((s, it) => {
          const p = c.presentes.find(x => x.id === it.presenteId);
          if (!p) return s;
          const qtd = Math.max(1, +it.qtd || 1);
          const valor = p.valor === 0 ? (+it.valor || 0) : qtd * (p.cotas > 0 ? p.valor / p.cotas : p.valor);
          itens.push({ presenteId: p.id, nome: p.nome, qtd, valor: +valor.toFixed(2) });
          return s + valor;
        }, 0);
        if (!itens.length || total <= 0) return erro(res, 400, 'itens inválidos');
        const pedido = { id: id('ped').toUpperCase(), conviteId: b.conviteId || null, nome: b.nome || '',
          whats: b.whats || '', mensagem: b.mensagem || '', itens, total: +total.toFixed(2),
          status: 'aguardando', criadoEm: agora() };
        c.pedidos.push(pedido); salvar(db);
        return enviar(res, 201, { pedido, pix: { chave: c.pixChave, copiaECola: pixPayload(c.pixChave, c.pixNome || c.noiva, c.pixCidade || 'BRASIL', pedido.total, pedido.id) },
          aviso: 'Pix direto na chave dos noivos, sem taxa. A confirmação aparece no painel quando o pagamento cair.' });
      }
      if (metodo === 'POST' && partes[4] === 'confirmar-pagamento') {
        // Webhook do provedor ou confirmação do Alisson/casal com token.
        // Noivos não confirmam na mão no painel: só recebem a confirmação.
        if (!autorizado(req, c)) return erro(res, 401, 'token do casal inválido');
        const pedido = c.pedidos.find(x => x.id === partes[3]);
        if (!pedido) return erro(res, 404, 'pedido não encontrado');
        if (pedido.status !== 'confirmado') {
          pedido.status = 'confirmado'; pedido.confirmadoEm = agora();
          for (const it of pedido.itens) { const p = c.presentes.find(x => x.id === it.presenteId); if (p && p.cotas > 0) p.recebidas += it.qtd; }
          salvar(db);
        }
        return enviar(res, 200, { ok: true, pedido });
      }
      if (metodo === 'GET' && autorizado(req, c)) return enviar(res, 200, c.pedidos);
      return erro(res, 405, 'método não permitido');
    }

    return erro(res, 404, 'rota não encontrada');
  } catch (e) { return erro(res, 400, e.message); }
});

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  servidor.listen(PORTA, () => console.log('Casamento API no ar na porta ' + PORTA));
}
