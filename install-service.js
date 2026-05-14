const Service = require('node-windows').Service;
const svc = new Service({
  name: 'AlembicOcean',
  description: 'Alembico OceanMD Integration Server',
  script: 'C:\\sites\\alembicoapp\\ocean-integration\\server.js',
  nodeOptions: [],
  env: [{ name: 'NODE_ENV', value: 'production' }]
});
svc.on('install', function() {
  console.log('Service installed. Starting...');
  svc.start();
});
svc.on('alreadyinstalled', function() {
  console.log('Already installed. Starting...');
  svc.start();
});
svc.install();
