# The container that tools/rattle.sh runs the Rattle compiler in, with the file system
# tools that the image tests use. Rattle runs on x86-64 Linux with AVX2 only.
FROM ubuntu:24.04
RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      zstd gcc libc6-dev ca-certificates file binutils time python3 \
      e2fsprogs dosfstools ntfs-3g exfatprogs hfsprogs mtools \
 && rm -rf /var/lib/apt/lists/*
