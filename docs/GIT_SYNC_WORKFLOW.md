# SGOU Scholar — Git, Sync & Release Workflow

This project uses a **3-directory local-to-production workflow**:

1. **Active Development Worktree (`develop` branch):**  
   `d:\Apps\sgou-database\.worktrees\v2`
2. **Root Local Repository (`main` branch):**  
   `d:\Apps\sgou-database`
3. **Production GitHub Mirror (`origin/main`):**  
   `D:\Github\sgou-slm-database` → `https://github.com/researchertizar/sgou-slm-database.git`

---

## Standard Release Sequence (Step-by-Step)

### 1. Verify & Commit in the Worktree (`develop`)
Always stage and commit all changes inside `d:\Apps\sgou-database\.worktrees\v2` first, and verify before syncing:

```powershell
cd d:\Apps\sgou-database\.worktrees\v2
npm run build
python scripts/validate_catalogue.py
npm test
git status -s
git add <files>
git commit -m "<type>(<scope>): <message>"
```

### 2. Fast-Forward `main` in the Root Repo
Bring the committed `develop` changes into `main` at `d:\Apps\sgou-database`:

```powershell
cd d:\Apps\sgou-database
git merge --ff-only develop
```

### 3. Sync Production Files to `D:\Github\sgou-slm-database`
Run the sync script from `d:\Apps\sgou-database`:

```powershell
python scripts/sync_to_github.py
```

> [!NOTE]
> `sync_to_github.py` copies production files from `d:\Apps\sgou-database` into `D:\Github\sgou-slm-database` and prunes obsolete files — it does **not** run `git commit` or `git push` inside `D:\Github\sgou-slm-database`.

### 4. Commit & Push from the Production Folder
Commit the synced working tree in `D:\Github\sgou-slm-database` and push to GitHub:

```powershell
cd D:\Github\sgou-slm-database
git add -A
git commit -m "<type>(<scope>): <message>"
git push origin main
```

---

## Common Pitfalls & Rules
- **Never leave modified files uncommitted in `.worktrees/v2`:** `sync_to_github.py` reads from `d:\Apps\sgou-database` (`main`), so uncommitted or unmerged worktree files will be missing in GitHub Actions CI.
- **Always commit inside `D:\Github\sgou-slm-database` after `sync_to_github.py`:** Running `git push` without committing the synced files will report `Everything up-to-date` and push nothing.
- **Version bumps:** Keep `package.json` (`"version"`), `data/manifest.json` (`"version"`), and fallback strings in `vite.config.mts` / `src/main.ts` / `src/telemetry/analytics.ts` in sync.
- **Ignored local folders:** `quiz-data/cache/` (downloaded PDFs) and `quiz-data/dist/` stay in `.gitignore` and are never committed.
