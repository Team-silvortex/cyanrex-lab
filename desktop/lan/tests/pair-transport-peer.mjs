// Only a pipe fixture. No keys, identity directories, network or Rust binaries.
import GioUnix from 'gi://GioUnix';
import System from 'system';

const input = new GioUnix.InputStream({fd: 0, close_fd: true});
const output = new GioUnix.OutputStream({fd: 1, close_fd: true});
const send = text => output.write_all(new TextEncoder().encode(text), null);
const hex = 'a'.repeat(64);
function expect(text) {
    const data = new TextDecoder().decode(input.read_bytes(512, null).get_data());
    if (data !== text) System.exit(91);
}

switch (ARGV[0]) {
case 'round':
    send('review\n');
    expect('approve ' + hex + '\n');
    send('approval\n');
    expect('peer ' + hex + hex + '\n');
    send('saved\n');
    break;
case 'single':
    send('review\n');
    expect(ARGV[1] + '\n');
    send('done\n');
    break;
case 'duplicate':
    send('review\n');
    expect('decline\n');
    expect('');
    break;
case 'invalid':
    send('review\n');
    expect('');
    break;
case 'before':
    expect('');
    break;
case 'stop':
    send('review\n');
    expect('');
    send('closing\n');
    break;
case 'abort':
    send('review\nlate\n');
    expect('');
    break;
case 'broken':
    input.close(null);
    send('review\n');
    break;
case 'limit':
    send('x'.repeat(65535) + '\n');
    break;
case 'overflow':
    send('x'.repeat(65536));
    expect('');
    break;
case 'truncated':
    send('partial');
    output.close(null);
    expect('');
    break;
case 'eof-first':
    send('done\n');
    output.close(null);
    expect('');
    break;
case 'soft-fault':
    send('review\n');
    expect('rotate ' + hex + '\n');
    send('unreadable\nlate\n');
    // Must be allowed to finish a pending write, even after the reader fails.
    expect('');
    System.exit(42);
    break;
default:
    System.exit(92);
}
