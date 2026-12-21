# Everything that makes the test images and runs the other recovery tools on them.
#
#   docker build -t recuva-bench tests/images
#
# The release is fixed, so the corpus comes out the same on every machine.
FROM ubuntu:26.04
ENV DEBIAN_FRONTEND=noninteractive LANG=C.UTF-8
RUN apt-get update -qq && apt-get install -y -qq --no-install-recommends \
      dosfstools e2fsprogs exfatprogs gdisk kmod mtools ntfs-3g util-linux \
      ffmpeg libheif-examples libheif-plugin-x265 libjpeg-turbo-progs p7zip-full webp \
      ext4magic extundelete foremost scalpel sleuthkit testdisk \
      python3 python3-pexpect \
    && rm -rf /var/lib/apt/lists/*
