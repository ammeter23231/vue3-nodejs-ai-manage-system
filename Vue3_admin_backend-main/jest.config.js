/** @type {import('jest').Config} */
module.exports = {
  testEnvironment: 'node',
  testTimeout: 90000,
  setupFilesAfterEnv: ['<rootDir>/test/jest.setup.js'],
  testMatch: ['<rootDir>/test/**/*.test.js'],
  forceExit: true,
  detectOpenHandles: true
};
