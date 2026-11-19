const { getDefaultConfig } = require('expo/metro-config');
const http = require('http');

const config = getDefaultConfig(__dirname);

const BACKEND_PREFIXES = [
  '/users',
  '/routes',
  '/sends',
  '/follows',
  '/messages',
  '/posts',
  '/ai',
  '/notifications',
];

config.server = {
  ...config.server,
  enhanceMiddleware: (middleware) => {
    return (req, res, next) => {
      if (req.url && BACKEND_PREFIXES.some((prefix) => req.url.startsWith(prefix))) {
        const proxyReq = http.request(
          {
            hostname: '127.0.0.1',
            port: 8000,
            path: req.url,
            method: req.method,
            headers: {
              ...req.headers,
              host: '127.0.0.1:8000',
            },
          },
          (proxyRes) => {
            res.writeHead(proxyRes.statusCode || 500, proxyRes.headers);
            proxyRes.pipe(res, { end: true });
          }
        );

        proxyReq.on('error', (err) => {
          res.statusCode = 502;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ detail: `Backend proxy error: ${err.message}` }));
        });

        req.pipe(proxyReq, { end: true });
        return;
      }

      return middleware(req, res, next);
    };
  },
};

module.exports = config;
