# TI Code Share

TI Code Share is a real-time collaborative code editor for technical interviews and pair programming. It uses [Angular](https://angular.dev/), [Monaco Editor](https://microsoft.github.io/monaco-editor/), and [Firebase Realtime Database](https://firebase.google.com/docs/database).

[Open TI Code Share](https://ti-code-share.web.app/)

## Share a room

1. Open the app and choose a display name, theme, and cursor color in **Settings**.
2. Select **Save**, then copy the editor URL, which ends in `/editor/<room-key>`.
3. Send that URL to the other participant. Both of you can edit the same code and see each other’s colored cursors and selections.

To try collaboration yourself, open the same editor URL in two tabs and move the cursor or select text in one tab. The other tab should show the change.

The hosted demo uses a shared backend. Use sample code and keep confidential code and secrets out of demo rooms.

## Local development

Use Node.js 22 and npm. See the [Angular version compatibility table](https://angular.dev/reference/versions) for supported versions.

```bash
git clone https://github.com/EgemenCiftci/ti-code-share.git
cd ti-code-share
npm ci
npm start
```

Open [http://localhost:4200](http://localhost:4200). The checked-in Firebase settings connect to the hosted project's database. To work with your own Firebase project, update the Firebase configuration in `src/environments/environment.development.ts`. For a production build against your own project, also update `src/environments/environment.ts`.

Run `npm run build` to create a production build or `npm test` to run the test suite.

## Editor options

- **Languages** — C#, HTML, Java, JavaScript, Markdown, Python, Ruby
- **Themes** — Visual Studio, Visual Studio Dark, High Contrast Black
