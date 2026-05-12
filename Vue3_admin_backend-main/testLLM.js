const https = require('https');

function testDeepSeekApiKey() {
  const apiKey = 'sk-be1dd257d640424e8cd0009aa3f70e11'; // 替换成你.env中的key，或者直接读取环境变量
  
  const payload = JSON.stringify({
    model: 'deepseek-chat',
    messages: [
      { role: 'user', content: 'Hello, this is a test. Please reply "ok" if you receive this message.' }
    ],
    temperature: 0.1,
    max_tokens: 10
  });

  const req = https.request(
    {
      hostname: 'api.deepseek.com',
      path: '/chat/completions',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
        'Content-Length': Buffer.byteLength(payload)
      },
      timeout: 15000
    },
    (res) => {
      let body = '';
      res.on('data', (chunk) => { body += chunk; });
      res.on('end', () => {
        console.log('状态码:', res.statusCode);
        if (res.statusCode === 200) {
          console.log('✅ API Key 有效！');
          try {
            const data = JSON.parse(body);
            console.log('模型回复:', data.choices[0].message.content);
          } catch (e) {
            console.log('解析响应失败，但API Key认证通过');
          }
        } else if (res.statusCode === 401) {
          console.log('❌ API Key 无效或已过期（401 Unauthorized）');
          console.log('返回信息:', body);
        } else if (res.statusCode === 402) {
          console.log('⚠️ API Key 有效，但账户余额不足（402 Payment Required）');
          console.log('请检查DeepSeek账户余额');
        } else {
          console.log('⚠️ 返回异常状态码:', res.statusCode);
          console.log('返回信息:', body);
        }
      });
    }
  );

  req.on('timeout', () => {
    req.destroy();
    console.log('❌ 请求超时，请检查网络连接');
  });
  
  req.on('error', (error) => {
    console.log('❌ 请求错误:', error.message);
  });
  
  req.write(payload);
  req.end();
}

testDeepSeekApiKey();