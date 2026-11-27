'use strict';
// Signs Garage Home into dist/GarageHome.wgt (signing deps in tools/signing).
// Needs AUTHOR_PW and DIST_PW; certificates from CERT_DIR (default ~/SamsungCertificate/garage).

const fs = require('fs');
const os = require('os');
const path = require('path');
const {execFileSync} = require('child_process');
const signingRequire = require('module').createRequire(path.join(__dirname, '..', 'tools', 'signing', 'package.json'));

const BUILDER = path.resolve(__dirname, '../../../../tools/build_widgets.py');
const CERTS = process.env.CERT_DIR || path.join(os.homedir(), 'SamsungCertificate', 'garage');
const OUT = path.join(__dirname, 'dist', 'GarageHome.wgt');

async function main() {
    const {AUTHOR_PW, DIST_PW} = process.env;
    if (!AUTHOR_PW || !DIST_PW) throw new Error('Set AUTHOR_PW and DIST_PW');
    const forge = signingRequire('node-forge');
    const JSZip = signingRequire('jszip');
    const {Signature} = signingRequire('tizen');
    const p12 = (name, pw) => forge.pkcs12.pkcs12FromAsn1(
        forge.asn1.fromDer(fs.readFileSync(path.join(CERTS, name)).toString('binary')), false, pw);

    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'corevo-home-sign-'));
    let contents;
    try {
        execFileSync('python3', [BUILDER, '--home-only', '--destination', directory], {stdio: 'inherit'});
        const widget = fs.readdirSync(directory).find(name => name.endsWith('.unsigned.wgt'));
        const unsigned = await JSZip.loadAsync(fs.readFileSync(path.join(directory, widget)));
        contents = await Promise.all(Object.values(unsigned.files).map(async file => ({
            uri: encodeURIComponent(file.name), data: await file.async('nodebuffer')
        })));
    } finally {
        fs.rmSync(directory, {recursive: true, force: true});
    }
    const authored = await new Signature('AuthorSignature', contents).sign(p12('author.p12', AUTHOR_PW));
    const signed = await new Signature('DistributorSignature', authored).sign(p12('distributor.p12', DIST_PW));

    const zip = new JSZip();
    for (const file of signed) zip.file(decodeURIComponent(file.uri), file.data);
    fs.mkdirSync(path.dirname(OUT), {recursive: true});
    fs.writeFileSync(OUT, await zip.generateAsync({type: 'nodebuffer', compression: 'DEFLATE'}));
    console.log('wrote ' + OUT);
}

main().catch(e => { console.error(e.message || e); process.exit(1); });
