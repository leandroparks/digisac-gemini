export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Método não permitido' });
  }

  try {
    const payload = req.body;
    console.log('Webhook de análise recebido:', JSON.stringify(payload));

    const data = payload.data || payload;
    const ticketId = data.ticketId || data.id;

    if (!ticketId) {
      return res.status(200).json({ status: 'sem ticketId' });
    }

    // 1. Busca as mensagens do chamado no Digisac
    const whereQuery = encodeURIComponent(JSON.stringify({ ticketId }));
    const digisacRes = await fetch(
      `${process.env.DIGISAC_URL}/api/v1/messages?where=${whereQuery}&order=[["timestamp","ASC"]]`,
      {
        headers: {
          Authorization: `Bearer ${process.env.DIGISAC_TOKEN}`,
        },
      }
    );

    if (!digisacRes.ok) {
      const erro = await digisacRes.text();
      console.error('Erro ao buscar histórico no Digisac:', erro);
      return res.status(500).json({ error: 'Falha ao buscar mensagens' });
    }

    const historicoData = await digisacRes.json();
    const mensagens = historicoData.data || historicoData || [];

    if (!mensagens.length) {
      return res.status(200).json({ status: 'conversa vazia' });
    }

    // 2. Formata a conversa para leitura do Gemini
    const transcricao = mensagens
      .filter((m) => m.text)
      .map((m) => `${m.isFromMe ? 'ATENDENTE' : 'CLIENTE'}: ${m.text}`)
      .join('\n');

    // 3. Envia para o Gemini analisar
    const promptAnalise = `
Analise esta conversa de atendimento de vendas e retorne um relatório curto e direto com:
1. Produto/interesse do cliente
2. Resultado (Venda fechada / Em orçamento / Perdida)
3. Principais objeções ou dúvidas
4. O que pode melhorar no atendimento

Conversa:
${transcricao}
`;

    const geminiRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${process.env.GEMINI_API_KEY}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: promptAnalise }] }],
        }),
      }
    );

    const geminiData = await geminiRes.json();
    const relatorio =
      geminiData?.candidates?.[0]?.content?.parts?.[0]?.text || 'Não foi possível gerar a análise.';

    // Exibe o relatório nos Logs da Vercel (depois podemos enviar para planilha ou e-mail)
    console.log(`=== ANÁLISE DO CHAMADO ${ticketId} ===\n${relatorio}`);

    return res.status(200).json({ status: 'analisado', ticketId, relatorio });
  } catch (error) {
    console.error('Erro na análise:', error);
    return res.status(500).json({ error: 'Erro interno' });
  }
}
