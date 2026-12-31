#!/usr/bin/env python3
# v2.42: theme splash pakai md_splash_logo (drawable-nodpi) + md_splash_bg (navy
# #0D1C3E = warna logo permanen). Dipakai build-apk.yml & build sandbox.
import io, re, sys
P = sys.argv[1] if len(sys.argv) > 1 else 'android/app/src/main/res/values/styles.xml'
NEW = ('<style name="AppTheme.NoActionBarLaunch" parent="Theme.SplashScreen">'
       '<item name="android:background">@color/md_splash_bg</item>'
       '<item name="windowSplashScreenBackground">@color/md_splash_bg</item>'
       '<item name="windowSplashScreenAnimatedIcon">@drawable/md_splash_logo</item>'
       '<item name="windowSplashScreenAnimationDuration">200</item>'
       '</style>')
s = io.open(P, encoding='utf-8').read()
pat = re.compile(r'<style name="AppTheme\.NoActionBarLaunch"[^>]*>.*?</style>', re.S)
s2, n = pat.subn(NEW, s)
if n == 0:
    s2 = s.replace('</resources>', NEW + '\n</resources>')
    n = 1
io.open(P, 'w', encoding='utf-8').write(s2)
ok = '@drawable/md_splash_logo' in s2 and '@color/md_splash_bg' in s2
print('styles.xml: splash dipatch (', n, ') -', 'OK' if ok else 'GAGAL')
sys.exit(0 if ok else 1)
