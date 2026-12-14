"""Add a fresh ?v= stamp to CSS/JS links so browsers load matching files after each update.
Run before committing:  python3 tools/stamp.py"""
import re, time
v = time.strftime('%Y%m%d%H%M')
for page in ('index.html', 'admin.html', 'track.html'):
    s = open(page).read()
    s = re.sub(r'((?:href|src)="(?:css|js)/[\w.-]+\.(?:css|js))(\?v=\w+)?"', r'\1?v=' + v + '"', s)
    open(page, 'w').write(s)
print('stamped', v)
