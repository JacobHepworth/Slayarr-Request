#!/bin/sh
# Makes the library: a few seconds of a test picture per title, named after Blender open films.
make() {
  mkdir -p "$(dirname "$1")"
  [ -f "$1" ] || /usr/lib/jellyfin-ffmpeg/ffmpeg -v error -f lavfi -i testsrc=s=640x360:d=5 -f lavfi -i sine=d=5 -c:v libx264 -preset ultrafast -c:a aac "$1"
}
nfo() { printf '<?xml version="1.0" encoding="utf-8"?>\n<%s><title>%s</title><year>%s</year><plot>%s</plot><uniqueid type="tmdb" default="true">%s</uniqueid><tmdbid>%s</tmdbid></%s>' "$2" "$3" "$4" "$5" "$6" "$6" "$2" > "$1"; }
cd /media/films || exit 1
make "movies/Sintel (2010)/Sintel (2010).mp4"; nfo "movies/Sintel (2010)/movie.nfo" movie Sintel 2010 "A girl looks for her dragon." 101
make "movies/Big Buck Bunny (2008)/Big Buck Bunny (2008).mp4"; nfo "movies/Big Buck Bunny (2008)/movie.nfo" movie "Big Buck Bunny" 2008 "A rabbit has had enough." 104
# This one has no numbers of other sites, only its name and year.
make "movies/Charge (2022)/Charge (2022).mp4"
make "shows/Caminandes (2013)/Season 01/Caminandes S01E01.mp4"; make "shows/Caminandes (2013)/Season 01/Caminandes S01E02.mp4"
nfo "shows/Caminandes (2013)/tvshow.nfo" tvshow Caminandes 2013 "A llama against a fence." 201
for n in "movies/Sintel (2010)/poster" "movies/Big Buck Bunny (2008)/poster" "shows/Caminandes (2013)/poster"; do
  [ -f "$n.jpg" ] || /usr/lib/jellyfin-ffmpeg/ffmpeg -v error -f lavfi -i "gradients=s=400x600:d=1:c0=0x335577:c1=0xcc7744" -frames:v 1 "$n.jpg"
done
chmod -R a+rX .
