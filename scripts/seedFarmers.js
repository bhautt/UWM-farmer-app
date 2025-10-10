const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DATA_DIR = path.join(__dirname, '..', 'data');
const FARMERS_FILE = path.join(DATA_DIR, 'farmers.json');

const seedFarmers = [
  {
    id: 'farmer-01',
    name: 'Alice Rodriguez',
    email: 'alice@upperwestmarket.com',
    priority: 1,
    password: 'market2024',
  },
  {
    id: 'farmer-02',
    name: 'Benjamin Carter',
    email: 'ben@upperwestmarket.com',
    priority: 2,
    password: 'market2024',
  },
  {
    id: 'farmer-03',
    name: 'Chloe Patel',
    email: 'chloe@upperwestmarket.com',
    priority: 3,
    password: 'market2024',
  },
  {
    id: 'farmer-04',
    name: 'Diego Rivera',
    email: 'diego@upperwestmarket.com',
    priority: 4,
    password: 'market2024',
  },
  {
    id: 'farmer-05',
    name: 'Emma Thompson',
    email: 'emma@upperwestmarket.com',
    priority: 5,
    password: 'market2024',
  },
  {
    id: 'farmer-06',
    name: 'Felix Wong',
    email: 'felix@upperwestmarket.com',
    priority: 6,
    password: 'market2024',
  },
  {
    id: 'farmer-07',
    name: 'Grace Nakamura',
    email: 'grace@upperwestmarket.com',
    priority: 7,
    password: 'market2024',
  },
];

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const iterations = 310000;
  const keylen = 32;
  const digest = 'sha256';
  const hash = crypto.pbkdf2Sync(password, salt, iterations, keylen, digest).toString('hex');
  return { salt, hash, iterations, keylen, digest };
}

const output = seedFarmers.map(({ password, ...rest }) => ({
  ...rest,
  password: hashPassword(password),
}));

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

fs.writeFileSync(FARMERS_FILE, JSON.stringify(output, null, 2));
console.log(`Seeded ${output.length} farmers to ${FARMERS_FILE}`);
