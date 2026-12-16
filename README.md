# PDX Bike Planner

## Run it

**On your computer** (needs Python 3): unzip the folder, then run `python3 start.py`
(on Windows, `py start.py`). Your browser opens the planner.

**Online:** you can host `index.html` yourself, but the free OpenStreetMap lookup servers ask that
apps built with AI tools not be served from instant-deploy hosts such as netlify.app or lovable.app,
and may block them. Running it locally with `start.py` is the safest choice.

Double-clicking `index.html` also opens it, but some map tile servers block pages opened that way.

An internet connection is required for routing, search, stops and facts.

## Install it as an app (PWA)

The planner is an installable web app. Once installed it opens from your home screen or app list in its own window, and the app itself opens even without a signal.

- **Computer:** run `python3 start.py`, open the page in Chrome or Edge, and click **Install app** in the panel (or the install icon in the address bar).
- **Phone:** installing needs the app served over **HTTPS**; a phone cannot install from your computer's `localhost`. Put the folder on a host you control (see the caution above about instant-deploy hosts), open the address on the phone, then use **Install app** (Android) or Share, then **Add to Home Screen** (iPhone/iPad, in Safari).
- **Offline:** the app itself, your routes and the map tiles you have already looked at still open. Drawing new auto-routes, search, stops and facts need a connection. Straight legs and editing still work.
- **iPhone note:** the installed app keeps its own storage, separate from Safari. Use **Backup file** and **Open backup...** to move routes across.
- **Updates:** if you edit the app files, change the version number in `sw.js` (for example `pdx-shell-v4` to `pdx-shell-v5`) so installed copies pick up the change.

## Ride it (GPS bike computer)

Tap **🚴 Ride** above the map (or **Ride this route** in the panel) to turn your phone into a bike computer.
**Free ride** records without a route, and **Follow a GPX…** navigates any GPX track (Strava, RideWithGPS, Komoot exports).

- **Map page:** live position, map that turns with you (tap ⬆/N for north up), breadcrumb trail, the part of the route you have done greys out. Drag to look around; it re-centers after 20 seconds or when you tap ◎.
- **Data fields:** tap any box to choose what it shows: speed, average and max speed, distance, ride time, elapsed, time of day, elevation, climbed, descended, grade, heading, heart rate (and zone), cadence, power (3 s, average, normalized, zone, W/kg), kJ and calories, lap time/distance/speed, distance and time to finish, arrival time, next turn, climb left, next stop, wind, temperature, rain chance, time to sunset, GPS accuracy and phone battery. **Data** is a full page of 8 big fields.
- **Navigation:** turn banner with distance and arrow, voice prompts ("In 0.2 miles, turn left"), off-course warning and automatic rerouting back to your route (or to its start), arrival alert.
- **Stops and facts:** waypoints you planned pop up as you approach (with left/right side), and facts are read aloud as you pass them.
- **Climbs:** climbs on the route are detected from its elevation. The Climb page shows the current or next climb with distance and climbing left, grade now and a colored profile, plus the next 5 miles and the whole route. You get a voice heads-up before each climb and at the top.
- **Recording:** Start, Pause/Resume, Lap, End. Auto-pause when stopped, auto-lap (off/1/5/10 mi or km), drink and food reminders. If the phone or browser dies, the ride is kept and you can resume or save it.
- **Ride history** (in the planner panel): every ride with its stats, export as **GPX** (with heart rate, cadence and power) or **TCX** (with laps) to upload to Strava, Garmin Connect, Intervals.icu or the Wahoo app.
- **Bluetooth sensors** (More page): heart-rate straps, speed/cadence sensors and power meters (standard Bluetooth LE, not ANT+). Works in Chrome on Android or a computer. iPhone and iPad browsers do not let web apps use Bluetooth.
- **Practice ride** (More page): rides your route with simulated GPS and sensors, so you can try everything indoors.

### Weather alerts for the way you are riding

The app checks the forecast for **where you will be and when you will be there**, using your direction of travel at each point:

- With a route: points along the rest of the route, timed with your average speed.
- Free ride: points ahead in the direction you are heading, plus a check on the wind for the way back.

You get a banner, beeps, vibration and a voice alert for: rain moving in ahead, thunderstorms, freezing rain, snow, possible ice, a headwind (and where it starts, for example after your route turns), strong gusts and crosswinds, heat, cold or a big temperature drop, sunset before you finish, National Weather Service alerts, and wildfire smoke (air quality). Thresholds are on the More page. It refreshes every 10 minutes, after 5 miles, or when you change direction. The Weather page shows a wind dial relative to you and a table of the forecast along the way. Before you leave, use **Weather along this route** in the planner panel with your departure time.

Weather comes from Open-Meteo (free, no account) and US alerts from the National Weather Service. Forecasts are a guide.

### Phone limits to know

- **Keep the app open and the screen on** while riding (the app asks the phone to keep the screen awake). Phones pause GPS for web apps in the background or with the screen off, especially iPhones. If that happens, the gap is joined with a straight line. Use a mount and a battery pack on long rides.
- Turn-by-turn and stops work offline once the ride has started. Rerouting, weather and new map tiles need signal; tiles you have already viewed are kept (up to about 2,500).
- Voice prompts start after your first tap on Start, because phones block sound until you touch the screen.

## Plan a route

- **+ Route**: click the map for the start, then each next point.
- Drag a point to move it. With a mouse, drag the route line to pull it onto another street.
- Click the line (or tap it on a phone) to insert a point or recolor that leg.
- **Waypoint**: click to drop a pin, then set its name, type, color and note.
- **Straight**: turns off auto-routing for one leg.

## Stops and facts

Draw a route first, then use **Stops & facts**:

- Finds restrooms, coffee shops and scenic stops (viewpoints, waterfalls, named peaks and beaches) up to 250 m, 500 m or 1 km from the route (OpenStreetMap data). Each one is placed where it really is, and its note says how far off the route it is.
- Adds random facts about places within 150 m of the route (Wikipedia). Optionally mixes in general Portland trivia that is not about the spot.
- Facts sit on the route at the closest point so they should pop up as you pass.
- The TCX file includes stops up to 1 km from the route (you judge whether that is too far). GPX includes all of them.
- In the TCX, restrooms are type Water, coffee shops are Food, and facts and viewpoints are Generic. Titles are cut to 10 characters; the full text is in the notes.
- Choose how many stops you want. **New random facts** re-rolls only the facts.
- Run it again after you change the route. Everything it adds is an ordinary waypoint you can edit or delete.
- Cafe and restroom details like opening hours come from volunteer-edited map data and can be out of date.

## Send it to your Wahoo

1. Click **Download GPX** and get the file onto your phone (AirDrop, email, cloud drive),
   or plan on the phone and use **Share GPX**.
2. Open the file with the Wahoo app.
3. Choose **Send to ELEMNT**.

Waypoint display on the device is documented for ELEMNT ACE, BOLT 3 and ROAM 3.
Custom colors are for the planner; do not expect them on the device.

## Services used

| Purpose | Service |
|---|---|
| Base map | CyclOSM (OSM France) or openstreetmap.org tiles |
| Bike network overlay | Oregon Metro RLIS bike routes |
| Routing | brouter.de, with routing.openstreetmap.de as backup |
| Search | Nominatim (OpenStreetMap) |
| Restrooms, coffee, viewpoints | Overpass API (OpenStreetMap), with a backup server |
| Facts | Wikipedia (CC BY-SA) and built-in trivia |
| Weather, air quality | Open-Meteo |
| US weather alerts | National Weather Service (api.weather.gov) |

These are free shared services meant for light use. If you plan to share the app widely,
read each provider's usage policy and consider hosting your own router.
Route points and searches are sent to these services. While riding, your approximate position and the points ahead on your route are sent to Open-Meteo and the National Weather Service for forecasts.
