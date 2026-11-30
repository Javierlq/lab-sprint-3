const express = require ('express');
const os = require('os');

const app = express();
const port = process.env.PORT || 8080;


app.get('/health', (req, res) => {
  res.status(200).json({ status: 'ok'});
});

app.get('/info', (req, res) => {
  res.status(200).json({
    app: 'devops-eval',
    version: '1.0.0',
    hostname: os.hostname()
  });
});

app.get('/secret-check', (req, res) => { 
  const secret = process.env.API_KEY || '';

  res.status(200).json({
    secret_loaded: Boolean(secret),
    length: secret.length
  });
});

app.listen(port, '0.0.0.0', () => { 
  console.log(`El servidor está escuchando en http://localhost:${port}`);
})

