const http = require('http');
const url = require('url');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const querystring = require('querystring');

const DATA_DIR = path.join(__dirname, '..', 'data');
const FARMERS_FILE = path.join(DATA_DIR, 'farmers.json');
const RESERVATIONS_FILE = path.join(DATA_DIR, 'reservations.json');
const SESSIONS_FILE = path.join(DATA_DIR, 'sessions.json');

const PUBLIC_DIR = path.join(__dirname, '..', 'public');

const SERVER_PORT = process.env.PORT || 3000;

function ensureDataFile(filePath, defaultValue) {
  if (!fs.existsSync(filePath)) {
    fs.writeFileSync(filePath, JSON.stringify(defaultValue, null, 2), 'utf-8');
  }
}

function readJson(filePath, defaultValue) {
  try {
    const data = fs.readFileSync(filePath, 'utf-8');
    return JSON.parse(data);
  } catch (error) {
    return defaultValue;
  }
}

function writeJson(filePath, value) {
  fs.writeFileSync(filePath, JSON.stringify(value, null, 2), 'utf-8');
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const iterations = 310000;
  const keylen = 32;
  const digest = 'sha256';
  const hash = crypto.pbkdf2Sync(password, salt, iterations, keylen, digest).toString('hex');
  return { salt, hash, iterations, keylen, digest };
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function parseCookies(cookieHeader) {
  const cookies = {};
  if (!cookieHeader) return cookies;
  cookieHeader.split(';').forEach((pair) => {
    const [name, ...rest] = pair.trim().split('=');
    if (!name) return;
    cookies[name] = decodeURIComponent(rest.join('='));
  });
  return cookies;
}

function parseBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      const buffer = Buffer.concat(chunks);
      const contentType = req.headers['content-type'] || '';
      if (contentType.includes('application/json')) {
        try {
          const parsed = JSON.parse(buffer.toString());
          resolve(parsed);
        } catch (err) {
          reject(err);
        }
      } else if (contentType.includes('application/x-www-form-urlencoded')) {
        const parsed = querystring.parse(buffer.toString());
        resolve(parsed);
      } else {
        resolve({ raw: buffer });
      }
    });
    req.on('error', reject);
  });
}

function verifyPassword(password, stored) {
  if (!stored) return false;
  if (typeof stored === 'string') {
    return stored === password;
  }
  if (!stored.hash || !stored.salt) return false;
  const derived = crypto.pbkdf2Sync(
    password,
    stored.salt,
    stored.iterations || 310000,
    stored.keylen || 32,
    stored.digest || 'sha256'
  );
  return crypto.timingSafeEqual(Buffer.from(stored.hash, 'hex'), derived);
}

ensureDataFile(FARMERS_FILE, []);
ensureDataFile(RESERVATIONS_FILE, []);
ensureDataFile(SESSIONS_FILE, {});

let farmers = readJson(FARMERS_FILE, []);
let reservations = readJson(RESERVATIONS_FILE, []);
let sessions = readJson(SESSIONS_FILE, {});

const farmersById = () => {
  const map = new Map();
  farmers.forEach((farmer) => map.set(farmer.id, farmer));
  return map;
};

function normalizeFarmerPasswords() {
  let mutated = false;
  farmers = farmers.map((farmer) => {
    if (!farmer) return farmer;
    if (!farmer.password || typeof farmer.password !== 'object' || !farmer.password.hash || !farmer.password.salt) {
      if (typeof farmer.password === 'string' && farmer.password.length > 0) {
        const hashed = hashPassword(farmer.password);
        const updated = { ...farmer, password: hashed };
        mutated = true;
        return updated;
      }
    }
    return farmer;
  });
  if (mutated) {
    saveFarmers();
    farmers = readJson(FARMERS_FILE, []);
  }
}

normalizeFarmerPasswords();

function saveFarmers() {
  writeJson(FARMERS_FILE, farmers);
}

function saveReservations() {
  writeJson(RESERVATIONS_FILE, reservations);
}

function saveSessions() {
  writeJson(SESSIONS_FILE, sessions);
}

function cleanupSessions() {
  const now = Date.now();
  let mutated = false;
  for (const [token, session] of Object.entries(sessions)) {
    if (!session || !session.expiresAt || session.expiresAt < now) {
      delete sessions[token];
      mutated = true;
    }
  }
  if (mutated) {
    saveSessions();
  }
}

function createSession(farmerId) {
  const token = crypto.randomBytes(30).toString('hex');
  const expiresAt = Date.now() + 1000 * 60 * 60 * 24; // 24 hours
  sessions[token] = { farmerId, expiresAt };
  saveSessions();
  return token;
}

function destroySession(token) {
  if (sessions[token]) {
    delete sessions[token];
    saveSessions();
  }
}

function getSessionFarmer(req) {
  cleanupSessions();
  const cookies = parseCookies(req.headers.cookie);
  const token = cookies.session;
  if (!token) return null;
  const session = sessions[token];
  if (!session) return null;
  const farmer = farmers.find((f) => f.id === session.farmerId);
  if (!farmer) {
    destroySession(token);
    return null;
  }
  return farmer;
}

function renderLayout(title, bodyContent, options = {}) {
  const { message, messageType, farmer } = options;
  const alert = message
    ? `<div class="alert ${messageType === 'error' ? 'alert-error' : 'alert-success'}">${escapeHtml(
        message
      )}</div>`
    : '';
  const nav = farmer
    ? `<nav class="top-nav"><span>Signed in as ${escapeHtml(farmer.name)} (priority ${escapeHtml(
        farmer.priority
      )})</span><form method="POST" action="/logout"><button type="submit">Sign out</button></form></nav>`
    : '';
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)}</title>
  <link rel="stylesheet" href="/public/css/styles.css" />
</head>
<body>
  <header>
    <h1>Upper West Market Stall Reservations</h1>
  </header>
  ${nav}
  <main>
    ${alert}
    ${bodyContent}
  </main>
  <footer>
    <p>&copy; ${new Date().getFullYear()} Upper West Market</p>
  </footer>
</body>
</html>`;
}

function renderLoginPage(message) {
  const content = `<section class="auth">
  <h2>Farmer Sign In</h2>
  <form method="POST" action="/login">
    <label>
      Email
      <input type="email" name="email" required />
    </label>
    <label>
      Password
      <input type="password" name="password" required />
    </label>
    <button type="submit">Sign in</button>
  </form>
</section>`;
  return renderLayout('Sign in', content, {
    message,
    messageType: message ? 'error' : undefined,
  });
}

function renderDashboard(farmer, query) {
  const farmersMap = farmersById();
  const today = new Date();
  const days = [];
  for (let i = 0; i < 30; i++) {
    const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() + i);
    const isoDate = date.toISOString().slice(0, 10);
    const dayReservations = reservations
      .filter((r) => r.date === isoDate)
      .map((r) => ({ ...r, farmer: farmersMap.get(r.farmerId) }))
      .sort((a, b) => a.stallNumber - b.stallNumber);

    const userReservation = dayReservations.find((r) => r.farmerId === farmer.id);
    const remaining = Math.max(0, 7 - dayReservations.length);
    const worstReservation = getLowestPriorityReservation(dayReservations);
    const canDisplace =
      worstReservation && worstReservation.farmer && farmer.priority < worstReservation.farmer.priority;
    const canReserve = dayReservations.length < 7 || canDisplace;

    days.push({
      isoDate,
      readableDate: date.toLocaleDateString(undefined, {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
      }),
      reservations: dayReservations,
      remaining,
      userReservation,
      canReserve,
      canDisplace,
      fullyBooked: dayReservations.length >= 7,
    });
  }

  const rows = days
    .map((day) => {
      const reservationsList = day.reservations
        .map((r) => {
          const name = r.farmer ? r.farmer.name : 'Unknown';
          return `<li>Stall ${r.stallNumber}: ${escapeHtml(name)} (priority ${escapeHtml(
            r.farmer ? r.farmer.priority : '?' 
          )})${r.farmerId === farmer.id ? ' <strong>(you)</strong>' : ''}</li>`;
        })
        .join('');
      const reservationDetails = reservationsList
        ? `<ul class="reservation-list">${reservationsList}</ul>`
        : '<p>No reservations yet.</p>';
      let action = '';
      if (day.userReservation) {
        action = `<form method="POST" action="/cancel" class="inline-form">
          <input type="hidden" name="reservationId" value="${escapeHtml(day.userReservation.id)}" />
          <button type="submit" class="secondary">Cancel</button>
        </form>`;
      } else if (day.canReserve) {
        action = `<form method="POST" action="/reserve" class="inline-form">
          <input type="hidden" name="date" value="${escapeHtml(day.isoDate)}" />
          <button type="submit">Reserve</button>
        </form>`;
      } else {
        action = `<span class="note">Fully booked. Higher priority required to displace.</span>`;
      }
      const status = day.fullyBooked
        ? day.canReserve
          ? 'Fully booked (eligible to displace)'
          : 'Fully booked'
        : `${day.remaining} stall(s) available`;
      return `<tr>
        <td data-title="Date">${escapeHtml(day.readableDate)}</td>
        <td data-title="Status">${escapeHtml(status)}</td>
        <td data-title="Reservations">${reservationDetails}</td>
        <td data-title="Action">${action}</td>
      </tr>`;
    })
    .join('');

  const message = query.msg ? decodeURIComponent(query.msg) : undefined;
  const messageType = query.type || 'success';

  const content = `<section>
  <h2>Upcoming 30 Days</h2>
  <p>Each market day has seven stalls. Higher priority farmers can displace lower priority reservations when capacity is reached.</p>
  <div class="table-wrapper">
    <table>
      <thead>
        <tr>
          <th scope="col">Date</th>
          <th scope="col">Status</th>
          <th scope="col">Reservations</th>
          <th scope="col">Action</th>
        </tr>
      </thead>
      <tbody>
        ${rows}
      </tbody>
    </table>
  </div>
</section>`;

  return renderLayout('Dashboard', content, {
    message,
    messageType,
    farmer,
  });
}

function getLowestPriorityReservation(resList) {
  if (!resList || resList.length === 0) return null;
  const sorted = [...resList].sort((a, b) => {
    const priorityA = a.farmer ? a.farmer.priority : Number.MAX_SAFE_INTEGER;
    const priorityB = b.farmer ? b.farmer.priority : Number.MAX_SAFE_INTEGER;
    if (priorityA === priorityB) {
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    }
    return priorityB - priorityA;
  });
  return sorted[0];
}

function validateReservationDate(dateInput) {
  if (!/\d{4}-\d{2}-\d{2}/.test(dateInput)) return false;
  const date = new Date(dateInput + 'T00:00:00');
  if (Number.isNaN(date.getTime())) return false;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const maxDate = new Date(today);
  maxDate.setDate(maxDate.getDate() + 29);
  return date >= today && date <= maxDate;
}

function handleStatic(req, res, pathname) {
  const safePath = path.normalize(path.join(PUBLIC_DIR, pathname.replace(/^\/public\//, '')));
  if (!safePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return true;
  }
  if (fs.existsSync(safePath) && fs.statSync(safePath).isFile()) {
    const ext = path.extname(safePath);
    const contentType = {
      '.css': 'text/css',
      '.js': 'application/javascript',
      '.png': 'image/png',
      '.jpg': 'image/jpeg',
      '.svg': 'image/svg+xml',
    }[ext] || 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': contentType });
    fs.createReadStream(safePath).pipe(res);
    return true;
  }
  return false;
}

const server = http.createServer(async (req, res) => {
  const parsedUrl = url.parse(req.url, true);
  const { pathname, query } = parsedUrl;

  if (pathname.startsWith('/public/')) {
    if (handleStatic(req, res, pathname)) {
      return;
    }
    res.writeHead(404);
    res.end('Not found');
    return;
  }

  if (req.method === 'GET' && pathname === '/login') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(renderLoginPage(query.error ? decodeURIComponent(query.error) : undefined));
    return;
  }

  if (req.method === 'POST' && pathname === '/login') {
    try {
      const body = await parseBody(req);
      const { email, password } = body;
      const normalizedEmail = String(email || '').trim().toLowerCase();
      const farmer = farmers.find((f) => f.email.toLowerCase() === normalizedEmail);
      if (!farmer || !verifyPassword(String(password || ''), farmer.password)) {
        res.writeHead(302, {
          Location: '/login?error=' + encodeURIComponent('Invalid email or password'),
        });
        return res.end();
      }
      const token = createSession(farmer.id);
      res.writeHead(302, {
        Location: '/',
        'Set-Cookie': `session=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${60 * 60 * 24}`,
      });
      return res.end();
    } catch (error) {
      res.writeHead(500, { 'Content-Type': 'text/plain' });
      res.end('Server error');
    }
    return;
  }

  if (req.method === 'POST' && pathname === '/logout') {
    const cookies = parseCookies(req.headers.cookie);
    if (cookies.session) {
      destroySession(cookies.session);
    }
    res.writeHead(302, {
      Location: '/login',
      'Set-Cookie': 'session=; Path=/; Max-Age=0',
    });
    res.end();
    return;
  }

  const farmer = getSessionFarmer(req);
  if (!farmer) {
    res.writeHead(302, { Location: '/login' });
    res.end();
    return;
  }

  if (req.method === 'GET' && pathname === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(renderDashboard(farmer, query));
    return;
  }

  if (req.method === 'POST' && pathname === '/reserve') {
    try {
      const body = await parseBody(req);
      const date = String(body.date || '');
      if (!validateReservationDate(date)) {
        res.writeHead(302, {
          Location: '/?msg=' + encodeURIComponent('Please choose a date within the next 30 days.') + '&type=error',
        });
        res.end();
        return;
      }
      const dayReservations = reservations
        .filter((r) => r.date === date)
        .map((r) => ({
          ...r,
          farmer: farmers.find((f) => f.id === r.farmerId),
        }));
      if (dayReservations.some((r) => r.farmerId === farmer.id)) {
        res.writeHead(302, {
          Location:
            '/?msg=' +
            encodeURIComponent('You already hold a reservation for this date.') +
            '&type=error',
        });
        res.end();
        return;
      }
      const availableStalls = new Set([1, 2, 3, 4, 5, 6, 7]);
      dayReservations.forEach((r) => availableStalls.delete(r.stallNumber));
      const createdAt = new Date().toISOString();

      if (dayReservations.length < 7) {
        const stallNumber = Math.min(...Array.from(availableStalls));
        const reservation = {
          id: crypto.randomUUID(),
          date,
          stallNumber,
          farmerId: farmer.id,
          createdAt,
        };
        reservations.push(reservation);
        saveReservations();
        res.writeHead(302, {
          Location: '/?msg=' + encodeURIComponent('Reservation confirmed for ' + date) + '&type=success',
        });
        res.end();
        return;
      }

      const lowest = getLowestPriorityReservation(dayReservations);
      if (!lowest || !lowest.farmer || farmer.priority >= lowest.farmer.priority) {
        res.writeHead(302, {
          Location:
            '/?msg=' +
            encodeURIComponent('All stalls are booked by farmers with higher or equal priority.') +
            '&type=error',
        });
        res.end();
        return;
      }

      const replacedFarmer = lowest.farmer;
      reservations = reservations.filter((r) => r.id !== lowest.id);
      const reservation = {
        id: crypto.randomUUID(),
        date,
        stallNumber: lowest.stallNumber,
        farmerId: farmer.id,
        createdAt,
      };
      reservations.push(reservation);
      saveReservations();
      res.writeHead(302, {
        Location:
          '/?msg=' +
          encodeURIComponent(
            `Reservation confirmed. You replaced ${replacedFarmer.name} on ${date}.`
          ) +
          '&type=success',
      });
      res.end();
      return;
    } catch (error) {
      console.error('Reservation error', error);
      res.writeHead(500, { 'Content-Type': 'text/plain' });
      res.end('Server error');
    }
    return;
  }

  if (req.method === 'POST' && pathname === '/cancel') {
    try {
      const body = await parseBody(req);
      const reservationId = String(body.reservationId || '');
      const existing = reservations.find((r) => r.id === reservationId && r.farmerId === farmer.id);
      if (!existing) {
        res.writeHead(302, {
          Location:
            '/?msg=' +
            encodeURIComponent('Unable to cancel reservation. Please try again.') +
            '&type=error',
        });
        res.end();
        return;
      }
      reservations = reservations.filter((r) => r.id !== reservationId);
      saveReservations();
      res.writeHead(302, {
        Location:
          '/?msg=' +
          encodeURIComponent('Reservation cancelled for ' + existing.date) +
          '&type=success',
      });
      res.end();
      return;
    } catch (error) {
      console.error('Cancel error', error);
      res.writeHead(500, { 'Content-Type': 'text/plain' });
      res.end('Server error');
    }
    return;
  }

  res.writeHead(404, { 'Content-Type': 'text/plain' });
  res.end('Not found');
});

server.listen(SERVER_PORT, () => {
  console.log(`Server listening on http://localhost:${SERVER_PORT}`);
});
