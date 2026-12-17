# TalkRandom

A simple site for talking to a random stranger by voice and text, with no sign-up.

## What it does
- **Random matching.** Press Start and you're paired with whoever else is waiting.
- **Voice + text.** Voice goes directly between the two browsers (WebRTC). If the mic is blocked, the person joins in text-only mode.
- **Next / Stop / Mute** buttons and a "Stranger is typing…" indicator.
- **Online count** on the screen.

## Safety features
- 18+ checkbox and a rules agreement before anyone can start.
- **Report button.** It ends the chat right away. When 3 *different* people report someone within 24 hours, that person is blocked for 24 hours. One person can't get someone banned alone.
- **Links are removed** from messages, which stops most scams and spam.
- **Spam limit** of 6 messages per 5 seconds, and messages can be at most 500 characters.
- You won't be matched again with the person you just skipped.
- **No chats are saved.** The server only passes messages along.
- You can add words to hide in `BLOCKED_WORDS` in `server.js`.

## Run it on your computer
1. Install Node.js (version 18 or newer) from nodejs.org.
2. Open a terminal in this folder and run:
   ```
   npm install
   npm start
   ```
3. Open http://localhost:3000 in **two** browser tabs and press Start in both. They'll get matched.

## Put it online for free (Render.com)
1. Make a free GitHub account and upload this folder as a new repository.
2. Go to render.com and sign in with GitHub. Choose **New → Web Service** and pick the repository.
3. Use these settings:
   - Build command: `npm install`
   - Start command: `npm start`
   - Instance type: **Free**
4. Click Create. After a few minutes you get a link like `https://talkrandom.onrender.com`.

Notes:
- The free plan "sleeps" after 15 minutes with no visitors, so the first visit can take about 30 seconds to load. A paid plan (around $7 USD/month) keeps it awake.
- The microphone only works on `https://` sites. Render gives you https automatically.
- Bans are kept in memory, so they reset if the server restarts. That's fine to start with; a database can be added later.

## Voice on strict networks (later)
Some mobile and office networks block direct connections. When that happens, text still works but voice may not. The fix is a **TURN server**. Metered.ca and Twilio both have free or cheap options. Add its details to the `ICE` list at the top of the script in `public/index.html`.

## Ideas for making money (later, once you have users)
- Ads, for example Google AdSense on the start screen. Don't put ads inside the chat.
- A paid "Plus" option: choose language or country, interest tags, no ads.
- Before you show ads or take payments, add a Privacy Policy and Terms page. Most ad networks require them.
