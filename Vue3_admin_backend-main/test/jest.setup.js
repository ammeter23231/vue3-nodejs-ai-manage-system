process.env.NODE_ENV = 'test';

const path = require('path');

require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

afterAll(async () => {
  const nock = require('nock');
  nock.cleanAll();
  nock.restore();
});
