"""Local test log. Use in trusted CREDEAL checkout with existing Vitest dependencies."""
import subprocess, pathlib, re, os, sys
root=pathlib.Path(sys.argv[1] if len(sys.argv)>1 else '.')
paths=['src/tests/'+x for x in ['qa/v9-editorial-invariant-suite.test.ts','qa/v10-ensemble-batch-and-assembler.test.ts','qa/live-pipeline-v2-l0-linter.test.ts','unit/magazine/send-gate.test.ts','unit/magazine/broker-round2-wave3-monthly-rone.test.ts','workspace/newsletter-monthly-charts-and-cadence-audit.test.tsx','workspace/monthly-charts-and-inbox-tiers.test.tsx']]
env={**os.environ,'VITEST_USE_LIVE_ENV':'0','NO_COLOR':'1','CI':'true'}
print('Local tests with VITEST_USE_LIVE_ENV=0. No real delivery or paid generation.')
print('Checkout:',subprocess.check_output(['git','-c','core.fsmonitor=false','rev-parse','HEAD'],cwd=root,text=True).strip())
if subprocess.check_output(['git','-c','core.fsmonitor=false','status','--short','--',*paths],cwd=root,text=True).strip():print('Local test changes detected.')
cmd=['node','node_modules/vitest/vitest.mjs','run',*paths,'--no-cache','--configLoader','bundle','--reporter=default','--maxWorkers=3']
print(' '.join(cmd))
r=subprocess.run(cmd,cwd=root,env=env,capture_output=True,encoding='utf8',timeout=150)
for stream in [r.stdout,r.stderr]:
 for line in stream.splitlines():
  line=re.sub(r'\x1b\[[0-9;]*m','',line).strip()
  if ('src/tests/' in line and ('tests' in line[11:] or 'FAIL' in line or 'tests)' in line or '❯' in line)) or line.startswith(('Test Files','Tests ','Duration ','AssertionError:','FAIL ')):
   print(line[:270])
print('Vitest exit:',r.returncode)
sys.exit(r.returncode)
