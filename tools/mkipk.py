# Writes an ar archive in the plain (BSD/ares-package) style webOS expects.
import sys, os, time
out, files = sys.argv[1], sys.argv[2:]
now = str(int(time.time()))
with open(out, 'wb') as o:
    o.write(b'!<arch>\n')
    for f in files:
        data = open(f, 'rb').read()
        hdr = (os.path.basename(f).ljust(16) + now.ljust(12) + '0'.ljust(6) + '0'.ljust(6)
               + '100644'.ljust(8) + str(len(data)).ljust(10) + '`\n')
        assert len(hdr) == 60
        o.write(hdr.encode()); o.write(data)
        if len(data) % 2: o.write(b'\n')
