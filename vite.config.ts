import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

const SEEDS_DIR = path.resolve(__dirname, 'src/seeds')
const BEDS_FILE = path.resolve(__dirname, 'src/beds_data.json')

const readSeedFile = (file) => {
  const data = JSON.parse(fs.readFileSync(path.join(SEEDS_DIR, file), 'utf8'))
  return Array.isArray(data) ? data : [data]
}
const writeSeedFile = (file, seeds) =>
  fs.writeFileSync(path.join(SEEDS_DIR, file), JSON.stringify(seeds, null, 2))

// Look a variety up by its name, not by a guessed filename: files may hold several
// varieties (initial_seeds.json) or be named differently
const findSeed = (name) => {
  for (const file of fs.readdirSync(SEEDS_DIR).filter(f => f.endsWith('.json'))) {
    const seeds = readSeedFile(file)
    const index = seeds.findIndex(s => s.name === name)
    if (index !== -1) return { file, seeds, index }
  }
  return null
}

const newSeedFilename = (name) => {
  const base = name.toLowerCase()
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'sorte'
  let file = `${base}.json`
  for (let i = 2; fs.existsSync(path.join(SEEDS_DIR, file)); i++) file = `${base}_${i}.json`
  return file
}

// Custom plugin to save seed JSON to filesystem
const saveSeedPlugin = () => ({
  name: 'save-seed-plugin',
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      if (req.url === '/api/save-seed' && req.method === 'POST') {
        let body = '';
        req.on('data', chunk => { body += chunk; });
        req.on('end', () => {
          try {
            const data = JSON.parse(body);
            const { seed, oldName } = data; // Expecting { seed, oldName? }
            
            if (oldName !== seed.name && findSeed(seed.name)) {
              res.statusCode = 409;
              res.end(JSON.stringify({ error: `"${seed.name}" gibt es schon.` }));
              return;
            }

            const existing = oldName ? findSeed(oldName) : null;
            const filename = existing ? existing.file : newSeedFilename(seed.name);
            if (existing) {
              existing.seeds[existing.index] = seed;
              writeSeedFile(filename, existing.seeds);
            } else {
              writeSeedFile(filename, [seed]);
            }

            // Keep the published bed plans of all seasons in step with a renamed variety
            if (oldName && oldName !== seed.name && fs.existsSync(BEDS_FILE)) {
              const seasons = JSON.parse(fs.readFileSync(BEDS_FILE, 'utf8'));
              let changed = false;
              for (const bed of Object.values(seasons).flat()) {
                for (const row of bed.rows) {
                  if (row.seedName === oldName) { row.seedName = seed.name; changed = true; }
                }
              }
              if (changed) fs.writeFileSync(BEDS_FILE, JSON.stringify(seasons, null, 2) + '\n');
            }
            
            res.statusCode = 200;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ success: true, filename }));
          } catch (err) {
            res.statusCode = 500;
            res.end(JSON.stringify({ error: err.message }));
          }
        });
      } else if (req.url === '/api/delete-seed' && req.method === 'POST') {
        let body = '';
        req.on('data', chunk => { body += chunk; });
        req.on('end', () => {
          try {
            const { name } = JSON.parse(body);
            const existing = findSeed(name);

            if (existing) {
              const rest = existing.seeds.filter((_, i) => i !== existing.index);
              if (rest.length > 0) {
                writeSeedFile(existing.file, rest);
              } else {
                fs.unlinkSync(path.join(SEEDS_DIR, existing.file));
              }
              res.statusCode = 200;
              res.end(JSON.stringify({ success: true }));
            } else {
              res.statusCode = 404;
              res.end(JSON.stringify({ error: 'Sorte nicht gefunden' }));
            }
          } catch (err) {
            res.statusCode = 500;
            res.end(JSON.stringify({ error: err.message }));
          }
        });
      } else if (req.url === '/api/save-beds' && req.method === 'POST') {
        let body = '';
        req.on('data', chunk => { body += chunk; });
        req.on('end', () => {
          try {
            const { seasons } = JSON.parse(body); // { "2026": Bed[], "2027": Bed[], ... }
            fs.writeFileSync(BEDS_FILE, JSON.stringify(seasons, null, 2) + '\n');
            res.statusCode = 200;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ success: true }));
          } catch (err) {
            res.statusCode = 500;
            res.end(JSON.stringify({ error: err.message }));
          }
        });
      } else if (req.url === '/api/list-images' && req.method === 'GET') {
        const imagesDir = path.resolve(__dirname, 'public/images');
        if (!fs.existsSync(imagesDir)) {
          res.end(JSON.stringify([]));
          return;
        }
        const files = fs.readdirSync(imagesDir).filter(f => 
          /\.(jpg|jpeg|png|gif|webp)$/i.test(f)
        );
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify(files));
      } else if (req.url === '/api/trigger-sync' && req.method === 'POST') {
        // Just log it for the agent to see in the console
        console.log('--- SYNC TRIGGERED ---');
        res.statusCode = 200;
        res.end(JSON.stringify({ success: true }));
      } else {
        next();
      }
    });
  }
});

export default defineConfig({
  plugins: [react(), saveSeedPlugin()],
})
