# Security

Recuva often runs as an administrator and reads disks that may be hostile, so we take reports seriously.

Please report a problem privately, through **Security > Report a vulnerability** on this repository. Say what you
did, what happened, and attach the smallest disk image that shows it. You will get an answer within a week.

What counts:

- A disk image that makes Recuva write outside the folder that you chose, or read or write out of bounds
- A way for a web page or another user to reach the interface's local server without its token
- A recovered file that can run code in the interface
- A write to the disk that is being recovered

A panic or an endless scan on a damaged disk is a bug and not a vulnerability. Please open an issue for it.

What the proof covers, and what it rests on, is in [docs/BUILDING.md](docs/BUILDING.md#what-the-proof-covers).
