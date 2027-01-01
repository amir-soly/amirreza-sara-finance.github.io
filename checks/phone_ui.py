"""Only for the throwaway emulator in upgrade.yml. No remote account or bank data."""
import re
import subprocess
import sys
import time
import xml.etree.ElementTree as ET

pkg='ir.amirsara.assistant.nativeapp'
def shell(*args):
    return subprocess.check_output(['adb','shell',*args],text=True,timeout=18)

def tap(label):
    for attempt in range(3):
        time.sleep(1)
        shell('uiautomator','dump','/sdcard/window.xml')
        root=ET.fromstring(shell('cat','/sdcard/window.xml'))
        for el in root.iter('node'):
            name=' '.join(el.get(k,'') for k in ('text','content-desc'))
            if label not in name: continue
            x,y,r,b=map(int,re.findall(r'\d+',el.get('bounds')))
            if r>x and b>y:
                shell('input','tap',str((x+r)//2),str((y+b)//2))
                print('Tapped',label)
                return
    raise RuntimeError('No accessible control for '+label)

if sys.argv[1]=='old':
    tap('امیررضا هستم')
    tap('ادامه روی همین گوشی')
    time.sleep(2)
    print('Local mode selected on 1.2.0')
else:
    shell('pm','grant',pkg,'android.permission.POST_NOTIFICATIONS')
    tap('تست اعلان')
    time.sleep(2)
    lines=shell('dumpsys','notification','--noredact').splitlines()
    if not any(pkg in l and 'id=709' in l for l in lines):
        raise RuntimeError('No test notice posted')
    print('Upgrade retained local onboarding and notification posted')
