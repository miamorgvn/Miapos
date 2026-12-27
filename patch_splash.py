#!/usr/bin/env python3
import io, re, sys
P = sys.argv[1] if len(sys.argv) > 1 else 'android/app/src/main/res/values/styles.xml'
NEW = ('<style name="AppTheme.NoActionBarLaunch" parent="Theme.SplashScreen">'
       '<item name="android:background">@color/splash_bg</item>'
       '<item name="windowSplashScreenBackground">@color/splash_bg</item>'
       '<item name="windowSplashScreenAnimatedIcon">@drawable/mia_splash_icon</item>'
       '</style>')
s = io.open(P, encoding='utf-8').read()
pat = re.compile(r'<style name="AppTheme\.NoActionBarLaunch"[^>]*>.*?</style>', re.S)
s2, n = pat.subn(NEW, s)
if n == 0:
    s2 = s.replace('</resources>', NEW + '\n</resources>')
    n = 1
io.open(P, 'w', encoding='utf-8').write(s2)
ok = '@drawable/mia_splash_icon' in s2 and '@color/splash_bg' in s2
print('styles.xml: splash dipatch (', n, ') -', 'OK' if ok else 'GAGAL')
sys.exit(0 if ok else 1)
