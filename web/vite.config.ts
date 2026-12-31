import react from '@vitejs/plugin-react';
export default { plugins: [react()], server: { proxy: { '/api': { target: 'https://localhost:8443', secure: false } } } };
