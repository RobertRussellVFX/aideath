// In dev the Vite server runs on a different port than the API/socket server,
// so point at localhost:3001. In production the client is served from the same
// origin as the server (single port behind one tunnel), so use same-origin ('').
const config = {
  SERVER_URL: import.meta.env.DEV
    ? 'http://localhost:3001'
    : (import.meta.env.VITE_SERVER_URL || ''),
};

export default config;
