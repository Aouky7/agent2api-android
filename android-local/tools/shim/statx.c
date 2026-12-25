/* 兼容垫片：本环境（proot）没有实现 statx(2)，一律返回 ENOSYS，
 * 而 rustc 1.90 的 File::metadata() 走 statx，导致 rmeta 写出阶段 panic。
 * 这里用 fstat/fstatat 模拟 statx。 */
#define _GNU_SOURCE
#include <sys/stat.h>
#include <sys/types.h>
#include <sys/sysmacros.h>
#include <fcntl.h>
#include <errno.h>
#include <string.h>
#include <unistd.h>
#include <stdlib.h>
#include <stdio.h>

#ifndef STATX_BASIC_STATS
#define STATX_BASIC_STATS 0x000007ffU
#endif

int statx(int dirfd, const char *pathname, int flags, unsigned int mask, struct statx *buf) {
    (void)mask;
    if (getenv("STATX_SHIM_DEBUG")) fprintf(stderr, "[statx-shim] fd=%d path=%s flags=%x\n", dirfd, pathname?pathname:"(null)", flags);
    struct stat st;
    int r;
    if ((flags & AT_EMPTY_PATH) && pathname && pathname[0] == '\0') {
        r = fstat(dirfd, &st);
    } else {
        r = fstatat(dirfd, pathname, &st, (flags & AT_SYMLINK_NOFOLLOW) ? AT_SYMLINK_NOFOLLOW : 0);
    }
    if (r != 0) return -1;
    memset(buf, 0, sizeof(*buf));
    buf->stx_mask = STATX_BASIC_STATS;
    buf->stx_blksize = (unsigned)st.st_blksize;
    buf->stx_nlink = (unsigned)st.st_nlink;
    buf->stx_uid = (unsigned)st.st_uid;
    buf->stx_gid = (unsigned)st.st_gid;
    buf->stx_mode = (unsigned short)st.st_mode;
    buf->stx_ino = (unsigned long long)st.st_ino;
    buf->stx_size = (unsigned long long)st.st_size;
    buf->stx_blocks = (unsigned long long)st.st_blocks;
    buf->stx_atime.tv_sec = (long long)st.st_atim.tv_sec;
    buf->stx_atime.tv_nsec = (unsigned)st.st_atim.tv_nsec;
    buf->stx_btime.tv_sec = (long long)st.st_ctim.tv_sec;
    buf->stx_btime.tv_nsec = (unsigned)st.st_ctim.tv_nsec;
    buf->stx_ctime.tv_sec = (long long)st.st_ctim.tv_sec;
    buf->stx_ctime.tv_nsec = (unsigned)st.st_ctim.tv_nsec;
    buf->stx_mtime.tv_sec = (long long)st.st_mtim.tv_sec;
    buf->stx_mtime.tv_nsec = (unsigned)st.st_mtim.tv_nsec;
    buf->stx_rdev_major = major(st.st_rdev);
    buf->stx_rdev_minor = minor(st.st_rdev);
    buf->stx_dev_major = major(st.st_dev);
    buf->stx_dev_minor = minor(st.st_dev);
    return 0;
}
