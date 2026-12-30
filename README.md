# Vega Robotics diary

HTML, CSS and JavaScript front end, a small Node.js server, and MongoDB Atlas.

## 1. Create the database (MongoDB Atlas)
1. Sign up at https://www.mongodb.com/atlas and create a **Free** cluster.
2. **Database Access**: add a database user with a username and password.
3. **Network Access**: add your current IP address.
4. On the cluster, click **Connect > Drivers > Node.js** and copy the connection string.

## 2. Run it on your computer
1. Install Node.js (current LTS version).
2. Copy `.env.example` to `.env`. Paste your connection string, replace
   DB_USER and DB_PASSWORD, and choose a TEAM_PASSCODE.
   If the password has symbols like @ # / :, URL-encode them (@ is %40),
   or use a long password of only letters and numbers.
3. In this folder run `npm install`, then `npm start`.
4. Open http://localhost:3000. Login: any username, password = TEAM_PASSCODE.

The `vega_diary` database and its collections appear after the first save.

## 3. Put it online so all three can use it
1. Push this folder to a **private** GitHub repository (`.env` is ignored).
2. On https://render.com create a **Web Service** from that repository.
   Build command: `npm install`. Start command: `npm start`.
3. Add MONGODB_URI and TEAM_PASSCODE under Environment.
4. In Atlas Network Access, allow Render's outbound IP addresses (shown in
   the Render service). `0.0.0.0/0` also works but lets any address try to
   connect, so use a very strong database password if you choose it.

Recording needs https (Render gives it) or localhost.

## Common problems
- "bad auth": wrong database username or password in MONGODB_URI.
- "Server selection timed out": your IP is not in Network Access.
- `querySrv` error: your network's DNS is blocking it; try another network.

## Good to know
- There is no delete button or delete route. Old wording is kept in each
  note's `history` field, visible in Atlas.
- The team password keeps outsiders out. Choosing a name is trust-based:
  anyone who has the password can pick any name.
- Voice notes are stored in MongoDB, up to 5 minutes each. The free cluster
  has limited storage (512 MB), so check usage now and then.
