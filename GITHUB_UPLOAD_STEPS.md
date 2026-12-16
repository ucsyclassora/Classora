# GitHub သို့ တင်ရန် အဆင့်များ / Upload steps

## မြန်မာ

1. GitHub တွင် **အလွတ် (empty)** repository အသစ်ဖန်တီးပါ (README/License မထည့်ပါနှင့်)။
2. zip ကို ဖြေပြီး ထို folder ထဲတွင်: `npm install` (အင်တာနက်လိုသည်) ပြီးလျှင် `package-lock.json` ကိုလည်း commit လုပ်ရမည်။ `npm run format` တစ်ကြိမ် run ပါ။
3. ```
   git init
   git add .
   git commit -m "feat: Classora 1.0.0-rc.1"
   git branch -M main
   git remote add origin https://github.com/<သင့်-username>/<repo>.git
   git push -u origin main
   ```
4. **`.env` ကို commit မလုပ်ပါနှင့်** (`.gitignore` က ကာထားသည်)။ Secrets များကို Vercel Environment Variables နှင့် GitHub → Settings → Secrets တွင်သာ ထည့်ပါ။
5. Vercel → Add New Project → ထို repo ကို import → `docs/runbooks/deploy-vercel-supabase.md` ထဲက env vars ထည့်ပြီး Deploy။
6. Build error ပေါ်လျှင် Vercel log ၏ ပထမဆုံး အနီရောင် error ကို Claude သို့ ပို့ပါ။

## English

1. Create an **empty** GitHub repository (no README/license).
2. Unzip, run `npm install` (network needed) and commit the generated `package-lock.json`; run `npm run format` once.
3. `git init && git add . && git commit -m "feat: Classora 1.0.0-rc.1" && git branch -M main && git remote add origin https://github.com/<you>/<repo>.git && git push -u origin main`
4. **Never commit `.env`**. Put secrets only in Vercel env vars / GitHub secrets.
5. Import the repo in Vercel, add the env vars from `docs/runbooks/deploy-vercel-supabase.md`, deploy.
6. If the build fails, send the first red error from the Vercel log to Claude.
