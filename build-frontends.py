import pathlib, subprocess, os, concurrent.futures, re
root=pathlib.Path('.').resolve()
def build(p):
 slug=p.name
 for f in (p/'src').rglob('*'):
  if f.suffix not in ['.ts','.tsx']: continue
  text=f.read_text()
  new=text.replace('"forge-cloud-session"',f'"forge-cloud-session-{slug}"').replace('"kit-from-suite"',f'"kit-from-suite-{slug}"').replace('<BrowserRouter>',f'<BrowserRouter basename="/modules/{slug}">')
  if new!=text:f.write_text(new)
 env={**os.environ,'VITE_FORGE_CLOUD_URL':f'/cloud/v1/{slug}','VITE_FORGE_CLOUD_ANON_KEY':'hosted-site'}
 log=subprocess.run(['node','node_modules/vite/bin/vite.js','build','--base',f'/modules/{slug}/'],cwd=p,env=env,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True)
 print(slug,log.returncode,log.stdout[-800:] if log.returncode else '',flush=True)
 if log.returncode:raise RuntimeError(slug)
with concurrent.futures.ThreadPoolExecutor(max_workers=3) as ex: list(ex.map(build, sorted((root/'apps').iterdir())))
