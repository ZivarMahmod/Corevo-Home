"""Build the optional unconfigured Garage Player. No channels, signing or TV access."""
import argparse,hashlib,json
from pathlib import Path
import subprocess
from build_widgets import ROOT,write_widget,inspect_widget

def build(destination):
    source=ROOT/'Corevo-Home-R2/source/home/player'
    files={}
    for p in sorted(source.rglob('*')):
        if p.is_symlink():raise ValueError('Player symlinks are not allowed')
        if p.is_file() and p.suffix in {'.html','.css','.js','.png','.svg','.xml'} and p.name not in {'preview.js','garage-config.js'}:
            if p.suffix=='.js':subprocess.run(['node','--check',str(p)],check=True,capture_output=True)
            files[p.relative_to(source).as_posix()]=p.read_bytes()
    files['garage-config.js']=b'window.GARAGE_CONFIG={standalone:true};\n'
    files['LICENSE']=(source.parent/'LICENSE').read_bytes()
    files['NOTICE.md']=(ROOT/'NOTICE.md').read_bytes()
    for name in ['qrcode-generator-MIT.txt','pako-MIT.txt','pako-Zlib.txt']:
        files['licenses/'+name]=(ROOT/'licenses'/name).read_bytes()
    # Original desktop-only sample list never belongs in an installed app.
    files['index.html']=files['index.html'].replace(b'<script src="preview.js"></script>',b'')
    package=Path(destination)/'garage-player-1.1.0.unsigned.wgt';write_widget(package,files)
    result=inspect_widget(package)
    if result['appId']!='GaragePlay.player':raise ValueError('Unexpected Player identity')
    return result

def main():
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--destination',type=Path,default=ROOT/'dist');args=parser.parse_args()
    print(json.dumps(build(args.destination),indent=2))
if __name__=='__main__':main()
