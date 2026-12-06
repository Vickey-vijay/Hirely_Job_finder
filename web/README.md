# Hirely Web

React 18 + Vite + TypeScript website. Styles live in `src/design/system.css` (the approved look: mint page, charcoal rail, white window, pastel tags, black pill buttons). Icons: Phosphor, fill and bold only.

```
npm install
npm run dev        # http://localhost:5173, needs the API on port 4000
npm run build      # typecheck and production build to dist/
```

```
src/
  App.tsx            routes and the signed-in guard
  api.ts             every call to the API, with plain error messages
  auth.tsx           sign-in state
  account.tsx        site settings and the signed-in account
  components/        app.tsx (shell, rail, credits, dialogs), public.tsx (public frame, plan cards)
  design/            system.css, Pet.tsx (the buddy), pet.css
  pages/             Landing, Login, Onboarding, Jobs, AiResume, Ask, Plans, Settings, Admin, About, Legal
```

Prices, credit costs and the refund text come from the server (`/api/public/config`). Test purchases are shown when the server reports them for the signed-in account.
