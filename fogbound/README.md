# FOGBOUND

A 2D (2.5D pixel art) 4 vs 1 survival horror game for the browser.
Four survivors repair generators and escape. One killer hunts them. Bots fill empty seats.
All art is drawn in code (original designs). No image or sound files.

- Play: https://sommon.cloud/fogbound/
- Offline vs bots works in the page. Online rooms need `server.js`.

## Files
- `game.js` - map generator, navigation grid, collision, line of sight (shared by server and browser)
- `sim.js` - match rules and bot AI (shared)
- `art.js` - pixel sprites and ground texture, drawn in code
- `client.js` - renderer, input, sound, HUD, lobby, offline mode
- `server.js` - Node HTTP + WebSocket server (rooms, 30 ticks/s). Serves at `/` and at `/fogbound/`.

## Run locally
    npm install
    node server.js        # http://localhost:8080/

## Deploy (VPS)
Docker project `fogbound` on the VPS. The container downloads these files from the
`fogbound` branch when it starts, installs `ws`, and runs `node server.js`.
Traefik routes `sommon.cloud/fogbound` to it. To publish a new version, push to this
branch and restart the container.
