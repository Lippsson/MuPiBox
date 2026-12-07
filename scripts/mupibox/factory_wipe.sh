#!/bin/bash
#
# Factory wipe - the last step of "MuPiBox zurücksetzen" (Einstellungen › System › Über die Box).
#
# The server has already put the box config and config.json back to the installed templates and removed the extensions
# (their units, udev rules and files). This script is what the server cannot do while it runs: it stops the player and the
# server, empties what the box kept (users, library entries, covers, logs, photos, caches), deletes the media files, takes
# the WiFi networks and the Bluetooth pairings away, and reboots. What is left is the state of a fresh installation
# without WiFi: the box is reachable by cable, or on its display (WiFi selection).
#
# It is called as root by the server (sudo) and only with --confirm, so that a stray call does nothing:
#   factory_wipe.sh --confirm
# FACTORY_WIPE_DRY=1 only prints what would be done (nothing is changed, no reboot).

if [ "$1" != "--confirm" ]; then
	echo "factory_wipe.sh: refusing to run without --confirm" >&2
	exit 2
fi

. /usr/local/bin/mupibox/mupi_paths.sh

DRY="${FACTORY_WIPE_DRY:-0}"
MEDIA_ROOT="/home/dietpi/MuPiBox"
WPACONF="/etc/wpa_supplicant/wpa_supplicant.conf"

do_() {
	if [ "${DRY}" = "1" ]; then
		echo "would run: $*"
	else
		"$@"
	fi
}

# What stands in a folder, but not the folder itself (it stays: the server and its scripts expect it)
empty_dir() {
	local dir="$1"
	[ -d "${dir}" ] || return 0
	# (-xdev: never into a mounted share - a NAS folder below media/ is not ours to empty)
	do_ find "${dir}" -xdev -mindepth 1 -delete 2>/dev/null
	return 0
}

[ "${DRY}" = "1" ] || sleep 3

# 1. nothing may write while the files go: the player and the server stop (pm2 of the user of the box; no "pm2 save",
#    so that the next boot starts them as they were)
PM2=$(command -v pm2 || echo /usr/local/bin/pm2)
do_ sudo -u dietpi env PM2_HOME=/home/dietpi/.pm2 "${PM2}" stop all >/dev/null 2>&1

# 2. what the box kept: users, library entries, covers, logs, photos, the extensions' leftovers, the lists of the day
for d in users library covers logs photos extensions; do
	empty_dir "${MUPI_DATA}/${d}"
done
do_ find "${MUPI_DATA}" -xdev -mindepth 1 -maxdepth 1 \( -type f -o -name 'kept-*' -o -name 'users' \) -exec rm -rf {} + 2>/dev/null
do_ rm -rf "${MUPI_DATA}/users"

# 3. what can be fetched again, and what the server wrote for itself (the WiFi lists are below)
empty_dir "${MUPI_CACHE}"
do_ rm -f "${MUPI_SERVER_CONFIG}/monitor.json" "${MUPI_SERVER_CONFIG}/network.json" "${MUPI_SERVER_CONFIG}/wlan.json"

# 4. the media files on the box (not a mounted share, see empty_dir) and the podcasts on the card
for d in media podcasts tts_files; do
	empty_dir "${MEDIA_ROOT}/${d}"
done
# (the folders of the media types are part of a fresh installation)
for d in audiobook music other cover youtube-dl NAS; do
	do_ install -d -o dietpi -g dietpi "${MEDIA_ROOT}/media/${d}"
done

# 5. WiFi: the networks of wpa_supplicant.conf go (its header - country, control interface - stays), the fixed addresses
#    of the box with them
if [ -f "${WPACONF}" ]; then
	if [ "${DRY}" = "1" ]; then
		echo "would remove $(grep -cE '^[[:space:]]*network[[:space:]]*=' "${WPACONF}") network block(s) of ${WPACONF}"
	else
		TMP=$(mktemp)
		awk 'BEGIN{skip=0} /^[[:space:]]*network[[:space:]]*=[[:space:]]*\{/{skip=1} {if(!skip)print} /^[[:space:]]*\}/{if(skip)skip=0}' "${WPACONF}" >"${TMP}" &&
			install -m 600 -o root -g root "${TMP}" "${WPACONF}"
		rm -f "${TMP}"
	fi
fi
do_ rm -f /etc/network/interfaces.d/mupibox-wifi

# 6. Bluetooth: every paired device is removed
if command -v bluetoothctl >/dev/null 2>&1; then
	for mac in $(bluetoothctl devices 2>/dev/null | awk '/^Device/{print $2}'); do
		do_ bluetoothctl remove "${mac}" >/dev/null 2>&1
	done
fi
do_ find /var/lib/bluetooth -mindepth 2 -maxdepth 2 -type d -regex '.*/\([0-9A-Fa-f][0-9A-Fa-f]:\)\{5\}[0-9A-Fa-f][0-9A-Fa-f]' -exec rm -rf {} + 2>/dev/null

# 7. the server comes up again at the next boot with a fresh installation's files (users, empty library) - the boot below
do_ sync
if [ "${DRY}" = "1" ]; then
	echo "dry run: nothing changed, no reboot"
else
	/sbin/reboot
fi
