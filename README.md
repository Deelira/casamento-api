# Casamento API — Alisson Lira

API separada do sistema de casamento, no mesmo padrão da **AL Vision**: o site do
casal e a página de venda **consomem esta API** em vez de guardar dados no navegador.
Presentes pagos via **Pix direto na chave dos noivos, sem taxa** — diferente das
plataformas que cobram 3,89% por presente.

- **Preço do site online:** R$ 500, pagamento único (Pix ou cartão via link da maquininha)
- **Stack:** Node.js puro (zero dependências), JSON, CORS liberado
- **Persistência atual:** arquivo `dados/db.json` (seed demo Ana e Pedro).
  Para muitos casais entre aparelhos, trocar por Supabase/PostgreSQL mantendo as rotas.

## Rodar

```bash
npm start          # porta 3333 (ou $PORT)
npm test           # testes da API
```

- Painel de teste (consome a API): `GET /`
- Cliente JS para o site: `GET /cliente.js`
- Saúde: `GET /saude` · Documentação JSON: `GET /api`

## Rotas

| Rota | Quem | O que faz |
|---|---|---|
| `GET /casais` | público | lista casais (slug, nomes, data, cidade) |
| `POST /casais` | público | cadastra casal, gera `slug` + `token` do painel, status `aguardando-pagamento` (R$ 500) |
| `GET /casais/:slug` | público | página do casal: dados + presentes com valor da cota |
| `PATCH /casais/:slug` | token | edita nomes, data, local, modelo, fonte, foto, chave Pix |
| `GET /casais/:slug/painel` | token | painel completo: convidados, pedidos e resumo |
| `POST /casais/:slug/pagamento-site` | — | registra pagamento do site; `confirmado:true` ativa |
| `GET /casais/:slug/presentes` | público | presentes escolhidos pelos noivos |
| `POST/PUT/DELETE .../presentes[/:id]` | token | noivos montam a lista (nome, valor, cotas, foto) |
| `GET .../convidados/buscar?nome=` | público | convidado acha o próprio convite |
| `GET/POST/PUT/DELETE .../convidados[/:id]` | token | lista fechada, acompanhantes nomeados pelos noivos |
| `POST /casais/:slug/presencas` | público | confirma presença só entre os nomes do convite |
| `POST /casais/:slug/pedidos` | público | presenteia: cria pedido + Pix copia-e-cola direto aos noivos |
| `POST .../pedidos/:id/confirmar-pagamento` | token/webhook | marca pago, soma cotas — noivos só recebem a confirmação |

Token: `Authorization: Bearer <token>` (devolvido uma vez no cadastro; guardado como hash).

## Exemplo — site consumindo a API

```html
<script src="https://casamento-api.onrender.com/cliente.js"></script>
<script>
  const api = CasamentoAPI('https://casamento-api.onrender.com');
  const casal = await api.casal('ana-e-pedro');          // página pública
  const convite = await api.buscarConvite('ana-e-pedro', 'Mariana');
  const pedido = await api.presentear('ana-e-pedro', {
    nome: 'Mariana Souza', conviteId: convite[0].id,
    itens: [{ presenteId: casal.presentes[0].id, qtd: 1 }] });
  // pedido.pix.copiaECola → QR Code / copia-e-cola para o convidado pagar
</script>
```

```bash
curl -X POST localhost:3333/casais -H 'Content-Type: application/json' \
  -d '{"noiva":"Maria","noivo":"João","cidade":"Cajazeiras · PB","pixChave":"maria@exemplo.com"}'
```

## Deploy (Render gratuito)

`render.yaml` incluso: criar serviço a partir deste repo (build `npm install`,
start `npm start`, health check `/saude`). Ressalva do plano free: o serviço
hiberna sem uso e o disco é efêmero — antes de vender em volume, ligar o banco
no Supabase e a confirmação automática de Pix via provedor/webhook.

## Limites honestos

- Pagamento do site e dos presentes ainda fecha com o Alisson (Pix/maquininha);
  a API registra e ativa, mas não cobra cartão nem confirma Pix sozinha sem gateway.
- A página atual (anaepedro.alissonlira.com.br) não foi alterada: ela passa a
  consumir esta API quando o endereço público estiver no ar.
