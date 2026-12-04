export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Método não permitido' });
  }

  try {
    const payload = req.body;
    // Ajuda a conferir os campos exatos no log da Vercel no primeiro teste
    console.log('Webhook recebido:', JSON.stringify(payload));

    const data = payload.data || payload;

    // 1. Evita loop infinito: ignora mensagens enviadas pela própria loja
    if (data.isFromMe || !data.text) {
      return res.status(200).json({ status: 'ignorado' });
    }

    const mensagemCliente = data.text;
    const contactId = data.contactId;
    const serviceId = data.serviceId;

    // 2. Instruções de atendimento da loja
    const systemPrompt = `
Você é o assistente virtual de atendimento da loja. Responda de forma educada, direta e natural, como no WhatsApp.
Regras obrigatórias:
- Produtos: jaquetas corta-vento personalizadas (não desbotam na lavagem), regatas, calças e shorts em helanca e collage.
- Pedido mínimo: 4 unidades por cor, modelo e produto.
- Não trabalhamos com amostra grátis.
- Após o pedido ser passado para a produção, os prazos seguem o fluxo da fábrica.
- Se o cliente pedir orçamento, pergunte o modelo, a quantidade e se já possui a arte/logo.
`;

    // 3. Chama a API do Gemini (modelo rápido para atendimento)
    const geminiResponse = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${process.env.GEMINI_API_KEY}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          system_instruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: 'user', parts: [{ text: mensagemCliente }] }],
        }),
      }
    );

    const geminiData = await geminiResponse.json();
    const respostaTexto =
      geminiData?.candidates?.[0]?.content?.parts?.[0]?.text ||
      'Olá! Já recebemos sua mensagem e nossa equipe vai te responder em instantes.';

    // 4. Envia a resposta de volta para o Digisac
    const digisacResponse = await fetch(`${process.env.DIGISAC_URL}/api/v1/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${process.env.DIGISAC_TOKEN}`,
      },
      body: JSON.stringify({
        text: respostaTexto,
        type: 'chat',
        contactId: contactId,
        serviceId: serviceId,
      }),
    });

    if (!digisacResponse.ok) {
      const erroDigisac = await digisacResponse.text();
      console.error('Erro ao enviar para o Digisac:', erroDigisac);
      return res.status(500).json({ error: 'Falha no envio ao Digisac' });
    }

    return res.status(200).json({ status: 'respondido' });
  } catch (error) {
    console.error('Erro geral no webhook:', error);
    return res.status(500).json({ error: 'Erro interno' });
  }
}
