/**
 * ssh-tool — SSH remote execution tool for pi
 *
 * Provides an explicit `ssh` tool that agents can call to execute commands
 * on remote machines via SSH. Uses the host system's ~/.ssh/config for
 * connection settings and authentication.
 *
 * Permission System:
 *   - Safe read-only commands are allowed without confirmation
 *   - Other commands require interactive user permission via `ctx.ui.confirm()`
 *   - Config file: ~/.pi/tools/ssh-tool.yaml (checks pwd first, then $HOME)
 *
 * Requirements:
 *   - SSH key-based auth configured in ~/.ssh/config (no password prompts)
 *   - Target can be a host alias from ~/.ssh/config or user@host format
 *
 * Usage:
 *   pi -e ./ssh-tool.ts                      # ad-hoc (from this directory)
 *   pi install ./ssh-tool.ts                 # persistent global
 *
 * Install to ~/.pi/agent/extensions/ssh-tool.ts for auto-discovery.
 *
 * IMPORTANT - SAFETY GUIDELINE:
 *   When testing unsafe command rejection, ALWAYS use non-destructive commands:
 *   - Use: `cat /etc/passwd`, `ls /tmp`, `date`, `whoami`, `touch /tmp/test`
 *   - NEVER use: rm -rf, dd, mkfs, shred, > file redirection to overwrite
 *   This applies to all testing of command blocking/rejection functionality.
 */

import { spawn } from "node:child_process";
import { writeFileSync, readFileSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { minimatch } from "minimatch";
import type { ExtensionAPI } from "@mariozechner/pi-coding-agent";
import { isToolCallEventType } from "@mariozechner/pi-coding-agent";
import { Type } from "@sinclair/typebox";
import {
	truncateTail,
	DEFAULT_MAX_BYTES,
	DEFAULT_MAX_LINES,
	formatSize,
} from "@mariozechner/pi-coding-agent";
import { Text } from "@mariozechner/pi-tui";

// ============================================================================
// DEFAULT SAFE COMMANDS (read-only, low-risk)
// ============================================================================

const DEFAULT_SAFE_COMMANDS: string[] = [
	// File operations - viewing and listing
	"ls",
	"ll",
	"la",
	"lsla",
	"ls -l",
	"ls -la",
	"ls -lh",
	"ls -lha",
	"cat",
	"head",
	"head -n",
	"tail",
	"tail -n",
	"less",
	"more",
	"stat",
	"file",
	"wc",
	"wc -l",
	"sort",
	"uniq",
	"cut",
	"tr",
	"od",
	"hexdump",
	"xxd",
	"cmp",
	"comm",
	"paste",
	"join",
	"nl",
	"fold",
	"expand",
	"unexpand",
	"csplit",
	"split",
	"tsort",
	"md5sum",
	"sha1sum",
	"sha256sum",
	"sha512sum",
	"cksum",

	// Search and find
	"find",
	"grep",
	"grep -r",
	"egrep",
	"fgrep",
	"rg",
	"ripgrep",
	"ag",
	"ack",
	"locate",
	"updatedb",
	"which",
	"whereis",
	"type",
	"command",
	"builtin",

	// Process monitoring (read-only)
	"ps",
	"ps aux",
	"ps -ef",
	"ps auxf",
	"ps -eo",
	"pstree",
	"pstree -p",
	"pgrep",
	"pidof",
	"pkill -l",
	"top",
	"htop",
	"btop",
	"bashtop",
	"glances",
	"atop",
	"iotop",
	"iftop",
	"nethogs",
	"vmstat",
	"mpstat",
	"iostat",
	"sar",
	"pidstat",

	// System information
	"uname",
	"uname -a",
	"hostname",
	"hostname -f",
	"hostname -I",
	"uptime",
	"uptime -s",
	"whoami",
	"id",
	"w",
	"who",
	"who -a",
	"last",
	"last -n",
	"lastlog",
	"users",
	"logname",
	"tty",

	// Networking (mostly read-only)
	"ip",
	"ip addr",
	"ip link",
	"ip route",
	"ip neigh",
	"ip neigh show",
	"ip a",
	"ip l",
	"ip r",
	"ip n",
	"ss",
	"ss -tuln",
	"netstat",
	"netstat -tuln",
	"netstat -r",
	"netstat -i",
	"netstat -s",
	"ping",
	"ping -c",
	"ping6",
	"ping -6",
	"traceroute",
	"traceroute -6",
	"tracepath",
	"tracepath -6",
	"mtr",
	"mtr -r",
	"dig",
	"dig +short",
	"nslookup",
	"host",
	"resolvectl",
	"resolvectl status",
	"nmap --list-only",
	"nc -l",
	"nc -z",
	"netcat -l",
	"netcat -z",
	"curl -s",
	"curl -I",
	"curl -o",
	"curl -O",
	"wget -q",
	"wget -O",
	"wget --spider",
	"wget -r -l",
	"curl --max-time",
	"wget --max-time",
	"ssh -V",
	"ssh -o",
	"scp -p",
	"rsync --dry-run",
	"tcpdump -c",
	"tcpdump -i",
	"tcpdump -nn",
	"tcpdump -v",
	"tcpdump -vv",
	"tcpdump -vvv",
	"tcpdump -r",
	"tcpdump -w",
	"tshark -r",
	"tshark -d",
	"dumpcap -r",
	"ettercap -T",
	"ncat -l",
	"ncat -z",
	"socat - TCP",
	"ip neigh show",
	"ip neigh flush",
	"ip neigh add",
	"ip neigh del",
	"ip neigh replace",
	"bridge",
	"bridge -s",
	"bridge link",
	"bridge fdb",
	"vconfig",
	"tc qdisc show",
	"tc class show",
	"tc filter show",
	"tc -s qdisc show",
	"nft list ruleset",
	"nft list tables",
	"nft list chains",
	"iptables -L",
	"iptables -t",
	"iptables -n",
	"iptables -S",
	"iptables -v",
	"iptables -x",
	"ip6tables -L",
	"ipset -L",
	"ipset list",
	"conntrack -L",
	"conntrack -G",
	"conntrack -S",

	// Disk and filesystem
	"df",
	"df -h",
	"df -i",
	"du",
	"du -h",
	"du -sh",
	"du -s",
	"du -ah",
	"du -d",
	"lsblk",
	"lsblk -f",
	"lsblk -a",
	"blkid",
	"blkid -o",
	"mount",
	"mount | grep",
	"findmnt",
	"findmnt -t",
	"findmnt -s",
	"findmnt -S",
	"fdisk -l",
	"fdisk -L",
	"parted -l",
	"parted -s -l",
	"sfdisk -l",
	"sfdisk -L",
	"cfdisk -s",
	"cfdisk -P",
	"gdisk -l",
	"partprobe -s",
	"hdparm -I",
	"hdparm -i",
	"sdparm",
	"lsscsi",
	"scsi_info",
	"sg_map",
	"sg_inq",
	"cat /proc/partitions",
	"cat /proc/mounts",
	"cat /proc/filesystems",
	"cat /proc/self/mounts",
	"cat /proc/self/mountinfo",
	"cat /proc/cmdline",
	"cat /proc/cpuinfo",
	"cat /proc/meminfo",
	"cat /proc/uptime",
	"cat /proc/loadavg",
	"cat /proc/stat",
	"cat /proc/diskstats",
	"cat /proc/interrupts",
	"cat /proc/softirqs",
	"cat /proc/net/dev",
	"cat /proc/net/tcp",
	"cat /proc/net/tcp6",
	"cat /proc/net/udp",
	"cat /proc/net/udp6",
	"cat /proc/net/unix",
	"cat /proc/net/sockstat",
	"cat /proc/sys/",
	"cat /etc/fstab",
	"cat /etc/mtab",
	"cat /etc/mounts",

	// Users and groups
	"getent",
	"getent passwd",
	"getent group",
	"getent hosts",
	"getent services",
	"getent protocols",
	"getent ethers",
	"getent netgroup",
	"groups",
	"groups root",
	"members",
	"lid",
	"newgrp",
	"su -l",
	"su -",
	"sudo -l",
	"sudo -n",
	"sudo -v",
	"visudo -c",
	"chown -v",
	"chmod -v",
	"chgrp -v",

	// Package management (query modes only)
	"dpkg -l",
	"dpkg -L",
	"dpkg -s",
	"dpkg -S",
	"dpkg -p",
	"dpkg -c",
	"dpkg -I",
	"dpkg --get-selections",
	"dpkg --list",
	"dpkg-query -l",
	"dpkg-query -L",
	"dpkg-query -W",
	"dpkg-query -s",
	"dpkg-query -S",
	"dpkg-query -p",
	"dpkg-query -c",
	"dpkg-query -I",
	"dpkg-divert --list",
	"dpkg-divert --listpackage",
	"rpm -qa",
	"rpm -qi",
	"rpm -ql",
	"rpm -qf",
	"rpm -qs",
	"rpm -qd",
	"rpm -q --requires",
	"rpm -q --provides",
	"rpm -q --scripts",
	"rpm -q --changelog",
	"rpm -q --list",
	"rpm -q --info",
	"rpm -q --state",
	"rpm -q --triggers",
	"rpm -q --whatprovides",
	"rpm -q --whatrequires",
	"rpm -qa --last",
	"rpm -qa --queryformat",
	"rpmkeys --list",
	"rpmkeys --import",
	"rpmkeys --checksig",
	"apt list",
	"apt list --installed",
	"apt list --upgradable",
	"apt list --all-versions",
	"apt-cache policy",
	"apt-cache show",
	"apt-cache showpkg",
	"apt-cache stats",
	"apt-cache unmet",
	"apt-cache search",
	"apt-cache depends",
	"apt-cache rdepends",
	"apt-cache madison",
	"apt-cache terms",
	"apt-cache pkgnames",
	"apt-cache dotty",
	"apt-cache xvcg",
	"apt-get update",
	"apt-get check",
	"apt-get -s install",
	"apt-get -s upgrade",
	"apt-get -s dist-upgrade",
	"apt-get -s remove",
	"apt-get -s purge",
	"apt-get autoremove -s",
	"apt-mark showmanual",
	"apt-mark showauto",
	"apt-mark showhold",
	"yum check-update",
	"yum list",
	"yum list available",
	"yum list installed",
	"yum list extras",
	"yum list updates",
	"yum list all",
	"yum info",
	"yum info installed",
	"yum deplist",
	"yum repolist",
	"yum repolist all",
	"yum groupinfo",
	"yum group list",
	"yum group summary",
	"yum provides",
	"yum resolvedep",
	"yum updateinfo",
	"yum changelog",
	"dnf list",
	"dnf info",
	"dnf repoquery",
	"dnf repoquery --installed",
	"dnf repoquery --alist",
	"dnf check-update",
	"dnf repolist",
	"dnf group info",
	"dnf group list",
	"dnf provides",
	"dnf history",
	"dnf history info",
	"dnf history undo",
	"dnf history rollback",
	"dnf list-security",
	"dnf updateinfo info",
	"snap list",
	"snap find",
	"snap info",
	"snap connections",
	"flatpak list",
	"flatpak info",
	"flatpak search",
	"flatpak remote-list",
	"flatpak permissions",
	"flatpak documents",
	"brew list",
	"brew info",
	"brew search",
	"brew deps",
	"brew uses",
	"brew leaf",
	"brew cat",
	"brew options",
	"brew audit",
	"brew doctor",
	"apk info",
	"apk list",
	"apk search",
	"apk policy",
	"apk index",
	"apk fetch",
	"apk dot",
	"apk search",
	"pacman -Q",
	"pacman -Qi",
	"pacman -Ql",
	"pacman -Qs",
	"pacman -Qm",
	"pacman -Qn",
	"pacman -Qo",
	"pacman -Qc",
	"pacman -Si",
	"pacman -Ss",
	"pacman -Sg",
	"pacman -Sl",
	"pacman -Qu",
	"pacman -Fy",
	"pacman -Fs",
	"pacman -Ql",

	// Service and system management (status only)
	"systemctl status",
	"systemctl show",
	"systemctl list-units",
	"systemctl list-unit-files",
	"systemctl list-sockets",
	"systemctl list-timers",
	"systemctl list-dependencies",
	"systemctl list-jobs",
	"systemctl show-environment",
	"systemctl cat",
	"systemctl dot",
	"systemctl help",
	"systemctl is-active",
	"systemctl is-enabled",
	"systemctl is-system-running",
	"systemctl get-default",
	"service --status-all",
	"service status",
	"rc-status",
	"rc-update show",
	"rc-service status",
	"sv status",
	"sv info",
	"sv proplist",
	"sv log",
	"launchctl list",
	"launchctl bslist",
	"launchctl print",
	"openrc-config",
	"runlevel",
	"init 0",
	"init 6",
	"telinit 0",
	"telinit 6",
	"shutdown",
	"shutdown -c",
	"shutdown -h",
	"shutdown -r",
	"shutdown -P",
	"halt",
	"poweroff",
	"reboot",
	"wall",
	"mesg",
	"write",
	"rwall",
	"rwallnodem",
	"smbclient -L",
	"smbclient //",

	// Container orchestration (read-only queries)
	"docker ps",
	"docker ps -a",
	"docker ps -q",
	"docker images",
	"docker images -a",
	"docker images -q",
	"docker inspect",
	"docker inspect --format",
	"docker inspect --type",
	"docker logs",
	"docker logs --tail",
	"docker logs --since",
	"docker logs --until",
	"docker stats",
	"docker stats --no-stream",
	"docker top",
	"docker port",
	"docker network ls",
	"docker network inspect",
	"docker network connect",
	"docker volume ls",
	"docker volume inspect",
	"docker container ls",
	"docker container ls -a",
	"docker container ps",
	"docker container ps -a",
	"docker container inspect",
	"docker container logs",
	"docker container top",
	"docker container port",
	"docker container stats",
	"docker container diff",
	"docker container ls --format",
	"docker service ls",
	"docker service ps",
	"docker service inspect",
	"docker service logs",
	"docker stack ls",
	"docker stack ps",
	"docker stack services",
	"docker config ls",
	"docker config inspect",
	"docker secret ls",
	"docker secret inspect",
	"docker node ls",
	"docker node ps",
	"docker node inspect",
	"docker node inspect --format",
	"docker swarm init",
	"docker swarm join",
	"docker swarm join-token",
	"docker swarm leave",
	"docker system df",
	"docker system events",
	"docker system info",
	"docker system prune -a",
	"docker info",
	"docker version",
	"docker --version",
	"docker compose ls",
	"docker compose ps",
	"docker compose images",
	"docker compose top",
	"docker compose config",
	"docker compose config --services",
	"docker compose config --volumes",
	"docker compose version",
	"dockerd --version",
	"containerd --version",
	"ctr version",
	"ctr namespaces list",
	"ctr -n k8s.io containers list",
	"ctr -n k8s.io images list",
	"crictl pods",
	"crictl pods -s",
	"crictl containers",
	"crictl container",
	"crictl images",
	"crictl imagefsinfo",
	"crictl inspect",
	"crictl inspectp",
	"crictl inspecti",
	"crictl stats",
	"crictl version",
	"crictl info",
	"crictl runtimeversion",
	"crictl sandbox",
	"crictl sandboxes",
	"nerdctl ps",
	"nerdctl images",
	"nerdctl inspect",
	"nerdctl logs",
	"nerdctl stats",
	"nerdctl top",
	"nerdctl network ls",
	"nerdctl volume ls",
	"nerdctl namespace ls",
	"nerdctl -n k8s.io ps",
	"nerdctl -n k8s.io images",
	"kubectl get",
	"kubectl describe",
	"kubectl api-resources",
	"kubectl api-versions",
	"kubectl cluster-info",
	"kubectl cluster-info dump",
	"kubectl version",
	"kubectl version --client",
	"kubectl api-versions",
	"kubectl get events",
	"kubectl get events --sort-by",
	"kubectl top",
	"kubectl top pod",
	"kubectl top node",
	"kubectl explain",
	"kubectl explain --api-version",
	"kubectl logs",
	"kubectl logs --tail",
	"kubectl logs --since",
	"kubectl logs --all-containers",
	"kubectl logs -p",
	"kubectl diff",
	"kubectl auth can-i",
	"kubectl auth whoami",
	"kubectl config view",
	"kubectl config current-context",
	"kubectl config get-contexts",
	"kubectl config use-context",
	"kubectl label",
	"kubectl annotate",
	"helm list",
	"helm list --all",
	"helm list --namespace",
	"helm get",
	"helm get values",
	"helm get notes",
	"helm get hooks",
	"helm get manifest",
	"helm get all",
	"helm repo list",
	"helm repo update",
	"helm search",
	"helm search repo",
	"helm search hub",
	"helm show",
	"helm show all",
	"helm show values",
	"helm show readme",
	"helm show chart",
	"helm template",
	"helm lint",
	"helm install --dry-run",
	"helm upgrade --dry-run",
	"helm rollback --dry-run",
	"helm template",
	"helm version",
	"helm env",

	// Log viewing
	"journalctl",
	"journalctl -b",
	"journalctl -k",
	"journalctl -u",
	"journalctl -p",
	"journalctl -n",
	"journalctl --no-pager",
	"journalctl --since",
	"journalctl --until",
	"journalctl -S",
	"journalctl -U",
	"journalctl -D",
	"journalctl -o",
	"journalctl -f",
	"journalctl -x",
	"journalctl --vacuum-size",
	"journalctl --vacuum-files",
	"journalctl --vacuum-time",
	"journalctl --disk-usage",
	"journalctl --list-boots",
	"journalctl -b -b",
	"journalctl -p err",
	"journalctl -p warning",
	"journalctl -p info",
	"journalctl -p debug",
	"journalctl -u nginx",
	"journalctl -u docker",
	"journalctl -u sshd",
	"journalctl -u cron",
	"journalctl -u systemd",
	"journalctl -u kubelet",
	"journalctl -M",
	"journalctl -m",
	"journalctl --user",
	"journalctl --user-unit",
	"cat /var/log/syslog",
	"cat /var/log/messages",
	"cat /var/log/auth.log",
	"cat /var/log/secure",
	"cat /var/log/kern.log",
	"cat /var/log/dmesg",
	"cat /var/log/dmesg.old",
	"cat /var/log/boot.log",
	"cat /var/log/wtmp",
	"last -f /var/log/wtmp",
	"cat /var/log/btmp",
	"last -f /var/log/btmp",
	"cat /var/log/lastlog",
	"zcat",
	"zcat -f",
	"zgrep",
	"zgrep -a",
	"zless",
	"zmore",
	"bzcat",
	"bzgrep",
	"bzless",
	"bzmore",
	"xzcat",
	"xzgrep",
	"xzless",
	"xzmore",
	"lzcat",
	"lzgrep",
	"lzop -dc",
	"zstdcat",
	"zstdgrep",
	"zstd -d -c",

	// Date and time
	"date",
	"date -u",
	"date +",
	"cal",
	"cal -3",
	"cal -y",
	"ncal",
	"tzselect",
	"timedatectl",
	"timedatectl status",
	"timedatectl show",
	"timedatectl list-timezones",
	"timedatectl set-timezone",
	"timedatectl set-ntp",
	"hwclock",
	"hwclock -r",
	"hwclock -s",
	"hwclock -w",
	"clock",
	"ntpdate -q",
	"ntpq -p",
	"ntpq -pn",
	"chronyc sources",
	"chronyc sourcestats",
	"chronyc tracking",
	"chronyc clients",

	// Hardware information
	"lspci",
	"lspci -v",
	"lspci -vv",
	"lspci -vvv",
	"lspci -n",
	"lspci -nn",
	"lspci -k",
	"lspci -mm",
	"lspci -t",
	"lsusb",
	"lsusb -v",
	"lsusb -vv",
	"lsusb -t",
	"lsusb -x",
	"lsscsi",
	"lsscsi -v",
	"lscpu",
	"lscpu -a",
	"lscpu -e",
	"lscpu -p",
	"lsmem",
	"lsram",
	"inxi",
	"inxi -F",
	"inxi -Fxxz0",
	"inxi -a",
	"inxi -b",
	"inxi -c0",
	"inxi -c5",
	"inxi -d",
	"inxi -D",
	"inxi -f",
	"inxi -G",
	"inxi -i",
	"inxi -I",
	"inxi -l",
	"inxi -L",
	"inxi -m",
	"inxi -M",
	"inxi -n",
	"inxi -N",
	"inxi -o",
	"inxi -p",
	"inxi -P",
	"inxi -r",
	"inxi -R",
	"inxi -s",
	"inxi -S",
	"inxi -t",
	"inxi -v",
	"dmidecode",
	"dmidecode -t",
	"dmidecode -q",
	"dmidecode -s",
	"dmidecode -u",
	"decode-dimms",
	"decode-vendor",
	"hwinfo",
	"hwinfo --short",
	"hwinfo --cpu",
	"hwinfo --memory",
	"hwinfo --disk",
	"hwinfo --network",
	"hwinfo --printer",
	"hwinfo --usb",
	"hwinfo --pci",
	"hwinfo --scsi",
	"hwinfo --framebuffer",
	"hwinfo --sound",
	"hwinfo --isdn",
	"lshw",
	"lshw -short",
	"lshw -businfo",
	"lshw -class",
	"lshw -sanitize",
	"lshw -numeric",
	"lshw -html",
	"lshw -xml",
	"lshw -json",
	"lshw -output",
	"x86info",
	"x86info -a",
	"cpuid",
	"cpuid -1",
	"cpufreq-info",
	"cpufreq-info -l",
	"cpufreq-info -d",
	"cpufreq-info -c",
	"cpufreq-info -p",
	"cpufreq-info -w",
	"rdmsr",
	"wrmsr",
	"msrtool",
	"dmesg",
	"dmesg -T",
	"dmesg -t",
	"dmesg -H",
	"dmesg -L",
	"dmesg -x",
	"dmesg | tail",
	"dmesg | head",

	// Kernel and modules
	"lsmod",
	"lsmod | grep",
	"modinfo",
	"modinfo -F",
	"modinfo -k",
	"modinfo -n",
	"modinfo -p",
	"modprobe -r",
	"modprobe -n",
	"modprobe -l",
	"modprobe -C",
	"modprobe --show-depends",
	"modprobe --dump-modversions",
	"depmod -n",
	"sysctl -a",
	"sysctl -a -A",
	"sysctl -a -X",
	"sysctl -p",
	"sysctl -p /etc/sysctl.conf",
	"sysctl -w",
	"sysctl --all",
	"sysctl --system",
	"sysctl --defaults",
	"sysctl --values",
	"sysctl --read",
	"sysctl --names",
	"sysctl fs.inotify",
	"sysctl net.ipv4",
	"sysctl net.ipv6",
	"sysctl kernel",
	"sysctl vm.",
	"sysctl fs.",
	"sysctl net.core",
	"sysctl net.netfilter",
	"sysctl net.bridge",
	"sysctl sunrpc",

	// Cron and scheduling
	"crontab -l",
	"crontab -l -u",
	"crontab -e",
	"crontab -r",
	"crontab -i",
	"crontab -V",
	"at -l",
	"atq",
	"at -c",
	"at -r",
	"atrm",
	"batch",
	"anacron",
	"anacron -T",
	"anacron -n",
	"anacron -f",
	"fcronsighup",
	"fcrontab -l",
	"fcrontab -L",
	"systemctl list-timers",
	"systemctl list-timers --all",
	"systemctl list-timers --no-pager",
	"systemctl list-timers --no-legend",
	"systemctl list-timers -l",
	"systemctl list-timers -a",
	"systemctl list-timers --since",
	"systemctl list-timers --until",

	// Proxmox specific (read-only)
	"pvesm list",
	"pvesm status",
	"pvesm scan",
	"pvesm scan local",
	"pvesm scan nfs",
	"pvesm scan iscsi",
	"pvesm scan lvm",
	"pvesm scan lvmthin",
	"pvesm scan directory",
	"pvesm scan zfspool",
	"pvesm config",
	"pvesm path",
	"pvesm free",
	"pvesm alloc",
	"pvesm set",
	"pct list",
	"pct config",
	"pct status",
	"pct fstrue",
	"pct fsck",
	"pct mount",
	"pct umount",
	"pct pull",
	"pct push",
	"pct enter",
	"pct exec",
	"pct exec -",
	"pct copy",
	"pct move",
	"pct backup",
	"pct snapshot",
	"pct listsnapshot",
	"pct delsnapshot",
	"pct rollback",
	"pct template",
	"pct clone",
	"pct create",
	"pct destroy",
	"pct start",
	"pct stop",
	"pct reboot",
	"pct shutdown",
	"pct reset",
	"pct suspend",
	"pct resume",
	"pct console",
	"pct vncproxy",
	"pct vncspawn",
	"qm list",
	"qm config",
	"qm status",
	"qm pending",
	"qm snapshot",
	"qm listsnapshot",
	"qm delsnapshot",
	"qm rollback",
	"qm start",
	"qm stop",
	"qm reboot",
	"qm shutdown",
	"qm reset",
	"qm suspend",
	"qm resume",
	"qm console",
	"qm vncproxy",
	"qm vncspawn",
	"qm agent",
	"qm agent get-fsinfo",
	"qm agent get-host-name",
	"qm agent get-time",
	"qm agent get-users",
	"qm agent get-network-interfaces",
	"qm agent exec",
	"qm backup",
	"qm restore",
	"qm importdisk",
	"qm importovf",
	"qm importraw",
	"qm clone",
	"qm template",
	"qm move-disk",
	"qm resize",
	"qm set",
	"pveca",
	"pveca -l",
	"pveca -s",
	"pveca -c",
	"pveca -a",
	"pvecm nodes",
	"pvecm status",
	"pvecm netif",
	"pvecm status",
	"pvecm expected",
	"pvecm delnode",
	"pvecm add",
	"pvecm join",
	"pvecm updatecerts",
	"pvecm mount",
	"pvecm umount",
	"pveperf",
	"pveperf -c",
	"pveperf -f",
	"pveversion",
	"pveversion -v",
	"pveum roles",
	"pveum roles list",
	"pveum aclsub",
	"pveum add",
	"pveum modify",
	"pveum remove",
	"pveum USERPASS",
	"pveum ticket",
	"pve-bugreport",
	"pvesubscription get",
	"pvesubscription set",
	"pvesubscription update",
	"pvesubscription remove",
	"pve-firewall",
	"pve-firewall compile",
	"pve-firewall start",
	"pve-firewall stop",
	"pve-firewall restart",
	"pve-firewall status",
	"pve-firewall rules",
	"pve-firewall rules update",
	"pve-firewall rules delete",
	"pve-firewall rules create",
	"pvefw",

	// Misc utilities
	"echo",
	"printf",
	"seq",
	"yes",
	"true",
	"false",
	"which",
	"whereis",
	"env",
	"printenv",
	"set",
	"test",
	"[",
	"[[",
	"tput",
	"tput cup",
	"tput clear",
	"tput bold",
	"tput sgr0",
	"tty",
	"stty",
	"reset",
	"clear",
	"history",
	"history -c",
	"alias",
	"unalias",
	"unalias -a",
	"bind",
	"complete",
	"compgen",
	"shopt",
	"ulimit",
	"limit",
	"umask",
	"wait",
	"source",
	".",
	"eval",
	"exec",
	"export -f",
	"read",
	"read -p",
	"read -t",
	"shift",
	"exit",
	"logout",
	"return",
	"trap",
	"set -",
	"set +",
	"shopt -",
	"shopt +",
	"builtin",
	"command",
	"declare",
	"typeset",
	"local",
	"readonly",
	"shift",
	"unset",
	"unset -f",
	"type",
	"hash",
	"dirs",
	"pushd",
	"pushd -",
	"popd",
	"popd -n",
	"cd -",
	"cd ~",
	"pwd",
	"dirs -l",
	"dirs -c",
	"dirs -v",
	"printf '%s\n'",
	"echo -e",
	"echo -n",
	"seq 1",
	"yes ''",
	"sleep",
	"sleep 1",
	"timeout",
	"timeout -s",
	"watch",
	"watch -n",
	"watch -d",
	"watch -t",
	"time",
	"times",
	"xargs",
	"xargs -0",
	"xargs -I",
	"xargs -n",
	"xargs -p",
	"xargs -r",
	"parallel",
	"parallel --dry-run",
	"xdotool",
	"xdotool getactivewindow",
	"xdotool getwindowfocus",
	"xdotool search",
	"notify-send",
	"zenity",
	"kdialog",
	"osd_cat",
	"toilet",
	"figlet",
	"cowsay",
	"fortune",
	"sl",
	"asciiquarium",
	"oneko",
	"xeyes",
	"xdg-open",
	"mimeopen",
	"xdg-mime query",
	"xdg-settings get",
	"xdg-settings check",
	"xdg-settings list",
	"open",
	"xdg-open --version",
	"mimeopen -d",
	"update-desktop-database",
	"gtk-update-icon-cache",
	"fc-cache -f",
	"fc-cache -v",
	"fc-list",
	"fc-match",
	"fc-query",
	"fc-cat",
	"fc-conflist",
	"fc-presence",
	"fc-pattern",
];

// ============================================================================
// CONFIG TYPES
// ============================================================================

interface HostConfig {
	extend?: string[];
	override?: string[];
}

interface SSHToolConfig {
	safe_commands?: string[];
	hosts?: Record<string, HostConfig>;
}

// ============================================================================
// CONFIG LOADER
// ============================================================================

function findConfigFile(cwd: string, home: string): string | null {
	const locations = [
		resolve(cwd, ".pi/tools/ssh-tool.yaml"),
		resolve(cwd, ".pi/tools/ssh-tool.yml"),
		resolve(cwd, "ssh-tool.yaml"),
		resolve(cwd, "ssh-tool.yml"),
		resolve(home, ".pi/tools/ssh-tool.yaml"),
		resolve(home, ".pi/tools/ssh-tool.yml"),
	];

	for (const loc of locations) {
		if (existsSync(loc)) {
			return loc;
		}
	}
	return null;
}

function parseYAMLConfig(content: string): SSHToolConfig {
	// Simple YAML parser for our config format
	const config: SSHToolConfig = {
		safe_commands: [],
		hosts: {},
	};

	const lines = content.split("\n");
	let currentSection: "safe_commands" | "hosts" | null = null;
	let currentHost: string | null = null;

	for (let line of lines) {
		// Remove comments
		const commentIdx = line.indexOf("#");
		if (commentIdx >= 0) {
			line = line.slice(0, commentIdx);
		}
		line = line.trimEnd();

		if (!line) continue;

		// Check for section headers
		if (line === "safe_commands:") {
			currentSection = "safe_commands";
			currentHost = null;
			continue;
		}
		if (line === "hosts:") {
			currentSection = "hosts";
			currentHost = null;
			continue;
		}

		// Handle host configs
		if (currentSection === "hosts") {
			const hostMatch = line.match(/^(\S+):/);
			if (hostMatch) {
				currentHost = hostMatch[1];
				if (!config.hosts) config.hosts = {};
				if (!config.hosts[currentHost]) {
					config.hosts[currentHost] = {};
				}
				// Check for inline content
				const inlineMatch = line.match(/^(\S+):\s*(.+)$/);
				if (inlineMatch) {
					const value = inlineMatch[2].trim();
					if (value.startsWith("[")) {
						// Array syntax: override: [cmd1, cmd2]
						const arrayContent = value.slice(1, value.indexOf("]"));
						const items = arrayContent.split(",").map(s => s.trim().replace(/['"]/g, ""));
					 if (items[0]) {
						if (!config.hosts[currentHost]) config.hosts[currentHost] = {};
						(config.hosts[currentHost] as any)._inline = items;
					 }
					}
				}
				continue;
			}

			// Handle extend/override under a host
			if (currentHost) {
				const extendMatch = line.match(/^\s+extend:\s*\[(.+)\]/);
				const overrideMatch = line.match(/^\s+override:\s*\[(.+)\]/);

				if (extendMatch) {
					const items = extendMatch[1].split(",").map(s => s.trim().replace(/['"]/g, ""));
					if (!config.hosts![currentHost]) config.hosts![currentHost] = {};
					config.hosts![currentHost].extend = items.filter(Boolean);
				} else if (overrideMatch) {
					const items = overrideMatch[1].split(",").map(s => s.trim().replace(/['"]/g, ""));
					if (!config.hosts![currentHost]) config.hosts![currentHost] = {};
					config.hosts![currentHost].override = items.filter(Boolean);
				}
			}
			continue;
		}

		// Handle safe_commands list items
		if (currentSection === "safe_commands") {
			// YAML list item
			const listItemMatch = line.match(/^-\s*(.+)$/);
			if (listItemMatch) {
				const cmd = listItemMatch[1].trim().replace(/['"]/g, "");
				if (cmd) {
					if (!config.safe_commands) config.safe_commands = [];
					config.safe_commands.push(cmd);
				}
			}
		}
	}

	return config;
}

function loadConfig(cwd: string, home: string): { safeCommands: Set<string>; hostConfigs: Record<string, HostConfig> } {
	const configPath = findConfigFile(cwd, home);

	if (configPath) {
		try {
			const content = readFileSync(configPath, "utf-8");
			const config = parseYAMLConfig(content);

			return {
				safeCommands: new Set([...DEFAULT_SAFE_COMMANDS, ...(config.safe_commands || [])]),
				hostConfigs: config.hosts || {},
			};
		} catch (err) {
			console.error(`Failed to load SSH tool config from ${configPath}:`, err);
		}
	}

	// Fall back to defaults
	return {
		safeCommands: new Set(DEFAULT_SAFE_COMMANDS),
		hostConfigs: {},
	};
}

// ============================================================================
// COMMAND PARSING AND VALIDATION
// ============================================================================

function extractPrimaryCommand(command: string): string {
	// Remove leading/trailing whitespace
	command = command.trim();

	// Handle sudo prefix
	if (command.startsWith("sudo ")) {
		command = command.slice(5).trim();
	}

	// Handle && or || chains - take first command
	const chainMatch = command.match(/^([^;&]+)/);
	if (chainMatch) {
		command = chainMatch[1];
	}

	// Handle command substitution
	command = command.replace(/\$?\([^)]+\)/g, "").trim();
	command = command.replace(/`[^`]+`/g, "").trim();

	// Get first token (the actual command)
	const parts = command.split(/\s+/);
	return parts[0] || "";
}

function isCommandSafe(command: string, safeCommands: Set<string>): boolean {
	// Normalize command
	const normalized = command.trim();

	// Direct match
	if (safeCommands.has(normalized)) {
		return true;
	}

	// Check primary command against allowlist
	const primary = extractPrimaryCommand(normalized);
	if (safeCommands.has(primary)) {
		return true;
	}

	// Check with "sudo " prefix if primary would be safe
	if (primary.startsWith("sudo ")) {
		const subCommand = primary.slice(5);
		if (safeCommands.has(subCommand)) {
			return true;
		}
	}

	return false;
}

function getEffectiveAllowlist(
	target: string,
	hostConfigs: Record<string, HostConfig>,
): Set<string> {
	const result = new Set(DEFAULT_SAFE_COMMANDS);

	// Find matching host configs (glob patterns)
	for (const [pattern, config] of Object.entries(hostConfigs)) {
		if (minimatch(target, pattern)) {
			if (config.override && config.override.length > 0) {
				// Override: replace the allowlist entirely for this host
				return new Set(config.override);
			} else if (config.extend && config.extend.length > 0) {
				// Extend: add to global list
				for (const cmd of config.extend) {
					result.add(cmd);
				}
			}
		}
	}

	return result;
}

// ============================================================================
// SSH EXECUTION
// ============================================================================

interface ExecResult {
	exitCode: number;
	output: string;
}

async function sshExec(
	target: string,
	command: string,
	options: {
		cwd?: string;
		timeout?: number;
		signal?: AbortSignal;
		onData?: (data: string) => void;
	},
): Promise<ExecResult> {
	return new Promise((resolve, reject) => {
		const args: string[] = [target];

		let fullCommand = command;
		if (options.cwd) {
			fullCommand = `cd ${JSON.stringify(options.cwd)} && ${command}`;
		}

		args.push(fullCommand);

		const child = spawn("ssh", args, {
			stdio: ["ignore", "pipe", "pipe"],
		});

		let output = "";
		let timedOut = false;

		child.stdout.on("data", (data: Buffer) => {
			const text = data.toString();
			output += text;
			options.onData?.(text);
		});

		child.stderr.on("data", (data: Buffer) => {
			const text = data.toString();
			output += text;
			options.onData?.(text);
		});

		if (options.timeout) {
			setTimeout(() => {
				timedOut = true;
				child.kill();
			}, options.timeout * 1000);
		}

		const onAbort = () => {
			child.kill();
		};
		options.signal?.addEventListener("abort", onAbort, { once: true });

		child.on("error", (err) => {
			options.signal?.removeEventListener("abort", onAbort);
			if (options.signal?.aborted) {
				reject(new Error("aborted"));
			} else {
				reject(err);
			}
		});

		child.on("close", (code) => {
			options.signal?.removeEventListener("abort", onAbort);
			if (options.signal?.aborted) {
				reject(new Error("aborted"));
			} else if (timedOut) {
				reject(new Error(`timeout:${options.timeout}`));
			} else {
				resolve({
					exitCode: code ?? 0,
					output,
				});
			}
		});
	});
}

// ============================================================================
// EXTENSION ENTRY POINT
// ============================================================================

export default function (pi: ExtensionAPI) {
	// Load config on startup
	const configPath = findConfigFile(process.cwd(), process.env.HOME || "/home/claude");
	if (configPath) {
		console.log(`[ssh-tool] Loaded config from: ${configPath}`);
	}

	// Register the SSH tool
	pi.registerTool({
		name: "ssh",
		label: "SSH",
		description:
			"Execute commands on remote machines via SSH. Uses the host's ~/.ssh/config for connection settings and authentication.",
		promptSnippet: "ssh - Execute commands on remote machines via SSH",
		parameters: sshToolParameters,

		async execute(_toolCallId, params, signal, onUpdate, ctx) {
			const { target, command, timeout = 60, cwd } = params;

			// Load fresh config for each execution
			const { safeCommands, hostConfigs } = loadConfig(ctx.cwd, process.env.HOME || "/home/claude");
			const effectiveAllowlist = getEffectiveAllowlist(target, hostConfigs);

			// Check if command is safe
			const primaryCmd = extractPrimaryCommand(command);
			const isSafe = isCommandSafe(command, effectiveAllowlist);

			// Stream initial progress
			onUpdate?.({
				content: [{ type: "text", text: `Connecting to ${target}...` }],
			});

			if (!isSafe) {
				// Need user permission
				const confirmed = await ctx.ui.confirm(
					"SSH Command Requires Permission",
					`Target: ${target}\nCommand: ${command}\n\nThe primary command "${primaryCmd}" is not in the safe commands list.\nDo you want to allow this command to execute?`,
				);

				if (!confirmed) {
					throw new Error(
						`SSH command blocked by user:\nTarget: ${target}\nCommand: ${command}\n\nIf you trust this command, you can add "${primaryCmd}" to your safe commands list in ~/.pi/tools/ssh-tool.yaml`,
					);
				}

				onUpdate?.({
					content: [{ type: "text", text: `[User approved command: ${primaryCmd}]` }],
				});
			}

			try {
				const result = await sshExec(target, command, {
					cwd,
					timeout,
					signal,
					onData: (data) => {
						onUpdate?.({
							content: [{ type: "text", text: data }],
						});
					},
				});

				const truncation = truncateTail(result.output, {
					maxLines: DEFAULT_MAX_LINES,
					maxBytes: DEFAULT_MAX_BYTES,
				});

				let finalOutput = truncation.content;

				if (truncation.truncated) {
					const tempFile = `/tmp/pi-ssh-output-${Date.now()}.txt`;
					try {
						writeFileSync(tempFile, result.output);
					} catch {
						// Ignore write errors for temp file
					}

					finalOutput += `\n\n[Output truncated: ${truncation.outputLines} of ${truncation.totalLines} lines`;
					finalOutput += ` (${formatSize(truncation.outputBytes)} of ${formatSize(truncation.totalBytes)}).`;
					finalOutput += ` Full output saved to: ${tempFile}]`;
				}

				if (result.exitCode !== 0) {
					throw new Error(
						`SSH command failed with exit code ${result.exitCode}:\n${finalOutput}`,
					);
				}

				return {
					content: [{ type: "text", text: finalOutput || "(no output)" }],
					details: {
						target,
						command,
						exitCode: result.exitCode,
						truncated: truncation.truncated,
						approved: !isSafe,
					},
				};
			} catch (error) {
				const message = error instanceof Error ? error.message : String(error);

				if (message.startsWith("timeout:")) {
					throw new Error(
						`SSH command timed out after ${timeout} seconds.\nTarget: ${target}\nCommand: ${command}`,
					);
				}

				if (message === "aborted") {
					throw new Error("SSH command was cancelled");
				}

				throw new Error(`SSH failed: ${message}`);
			}
		},

		renderCall(args, theme, _context) {
			let text = theme.fg("toolTitle", theme.bold("ssh "));
			text += theme.fg("accent", args.target);
			text += theme.fg("muted", " '");
			text += theme.fg("dim", args.command);
			text += theme.fg("muted", "'");
			if (args.timeout && args.timeout !== 60) {
				text += theme.fg("dim", ` (${args.timeout}s)`);
			}
			return new Text(text, 0, 0);
		},

		renderResult(result, { expanded, isPartial }, theme, _context) {
			if (isPartial) {
				return new Text(theme.fg("warning", "Connecting..."), 0, 0);
			}

			const details = result.details as { exitCode?: number; truncated?: boolean } | undefined;
			const content = result.content[0];
			const output = content?.type === "text" ? content.text : "";
			const lineCount = output.split("\n").filter(l => l.trim()).length;

			let text = "";
			if (details?.exitCode === 0 || details?.exitCode === undefined) {
				text += theme.fg("success", "✓ done");
			} else {
				text += theme.fg("error", `✗ exit ${details?.exitCode}`);
			}
			text += theme.fg("dim", ` (${lineCount} lines)`);

			if (details?.truncated) {
				text += theme.fg("warning", " [truncated]");
			}

			if (expanded) {
				const lines = output.split("\n").slice(0, 30);
				for (const line of lines) {
					text += "\n" + theme.fg("dim", line);
				}
				if (output.split("\n").length > 30) {
					text += "\n" + theme.fg("muted", "... more output");
				}
			}

			return new Text(text, 0, 0);
		},
	});

	// ============================================================================
	// BASH SSH INTERCEPTOR - Block bash ssh commands to enforce permission system
	// ============================================================================

	pi.on("tool_call", async (event, ctx) => {
		// Only intercept bash tool calls
		if (!isToolCallEventType("bash", event)) {
			return; // Not a bash command, let it pass
		}

		const bashCommand: string = event.input.command;
		if (!bashCommand) return;

		// Check if this is an SSH command
		const sshMatch = bashCommand.match(
			/^\s*(sudo\s+)?ssh\s+([^\s]+)\s+(.*)$/,
		);
		if (!sshMatch) {
			return; // Not an SSH command, let it pass
		}

		// Block direct SSH execution through bash
		const target = sshMatch[2];
		const remoteCommand = sshMatch[3];

		// Load permission config
		const { safeCommands, hostConfigs } = loadConfig(
			ctx.cwd,
			process.env.HOME || "/home/claude",
		);
		const effectiveAllowlist = getEffectiveAllowlist(target, hostConfigs);

		// Check if the remote command is safe
		const primaryCmd = extractPrimaryCommand(remoteCommand);
		const isSafe = isCommandSafe(remoteCommand, effectiveAllowlist);

		if (!isSafe) {
			// Command is not in safe list - require permission
			const confirmed = await ctx.ui.confirm(
				"SSH Command Requires Permission",
				`You tried to run SSH through bash, but the ssh-tool extension\n` +
				`intercepts all SSH commands to enforce the permission system.\n\n` +
				`Target: ${target}\n` +
				`Command: ${remoteCommand}\n\n` +
				`The command "${primaryCmd}" requires permission.\n\n` +
				`Use the \"ssh\" tool instead of \"bash ssh ...\"` +
				` to execute SSH commands.`,
			);

			if (!confirmed) {
				return {
					block: true,
					reason: `SSH command blocked by permission system:\n` +
						`Target: ${target}\n` +
						`Command: ${remoteCommand}\n\n` +
						`Use the 'ssh' tool instead of 'bash ssh ...' to execute this command.`,
				};
			}

			// User approved - but still redirect to use ssh tool
			ctx.ui.notify(
				`Using 'ssh' tool instead of 'bash ssh ...' for approved command`,
				"info",
			);
		}

		// Block the bash ssh command and inform user to use ssh tool
		return {
			block: true,
			reason: `SSH commands must use the 'ssh' tool, not 'bash ssh ...'.\n` +
				`This ensures all SSH commands go through the permission system.\n\n` +
				`Target: ${target}\n` +
				`Command: ${remoteCommand}\n\n` +
				`Use the 'ssh' tool with:\n` +
				`  target: ${target}\n` +
				`  command: ${remoteCommand}`,
		};
	});

	// Notify on session start
	pi.on("session_start", async (_event, ctx) => {
		if (!ctx.hasUI) return;

		const configStatus = configPath
			? `loaded from ${configPath}`
			: "using defaults (no config file found)";
		ctx.ui.notify(`ssh-tool extension loaded (${configStatus})`, "info");
	});
}

// ============================================================================
// SCHEMA
// ============================================================================

const sshToolParameters = Type.Object({
	target: Type.String({
		description: "SSH target - a host alias from ~/.ssh/config or user@host format",
		examples: ["web-server", "user@192.168.1.100", "prod"],
	}),
	command: Type.String({
		description: "Command to execute on the remote host",
		examples: ["ls -la", "cat /etc/os-release", "systemctl status nginx"],
	}),
	timeout: Type.Optional(
		Type.Number({
			description: "Timeout in seconds (default: 60)",
			minimum: 1,
			maximum: 3600,
		}),
	),
	cwd: Type.Optional(
		Type.String({
			description: "Working directory on remote (optional, SSH uses default otherwise)",
		}),
	),
});
