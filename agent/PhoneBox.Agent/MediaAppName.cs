namespace PhoneBox.Agent;

/// <summary>
/// The player name Now playing shows (and the lyrics widget's per-player timing offset matches on). Kept apart from
/// the Windows MediaMonitor so it compiles, and is tested, on every platform.
/// </summary>
internal static class MediaAppName
{
    /// <summary>A friendly name for well-known players; anything else is the app's ID without its last dotted part.</summary>
    internal static string Friendly(string id)
    {
        var l = id.ToLowerInvariant();
        if (l.Contains("applemusic")) return "Apple Music"; // AppleInc.AppleMusicWin_…!App, otherwise reported as "AppleInc"
        if (l.Contains("amazonmobilellc.amazonmusic") || l is "amazon music" or "amazon music.exe") return "Amazon Music"; // AMAZONMOBILELLC.AMAZONMUSIC (#2763); its process has the space
        if (l.Contains("spotify")) return "Spotify";
        if (l.Contains("chrome")) return "Chrome";
        if (l.Contains("firefox") || l.Contains("308046b0af4a39cb")) return "Firefox";
        // Zen, built on Firefox, reports a hash of its install folder too: F0DC299D809B9700 for the default one (#2017)
        if (l.Contains("f0dc299d809b9700") || l is "zen" or "zen.exe" || l.EndsWith("\\zen.exe")) return "Zen";
        if (l.Contains("msedge")) return "Edge";
        // Token-boundary matching keeps random browser app-ID hashes ("Vivaldi.Q7K2MPVA…") from colliding with player names.
        if (System.Text.RegularExpressions.Regex.IsMatch(l, @"(?<![a-z0-9])video\.ui(?![a-z0-9])")) return "Movies & TV";
        if (System.Text.RegularExpressions.Regex.IsMatch(l, @"(?<![a-z0-9])mpv(?![a-z0-9])")) return "mpv";
        if (System.Text.RegularExpressions.Regex.IsMatch(l, @"(?<![a-z0-9])mpc-hc(?![a-z])")) return "MPC-HC";
        if (System.Text.RegularExpressions.Regex.IsMatch(l, @"(?<![a-z0-9])mpc-be(?![a-z])")) return "MPC-BE";
        if (System.Text.RegularExpressions.Regex.IsMatch(l, @"(?<![a-z0-9])potplayer")) return "PotPlayer";
        if (System.Text.RegularExpressions.Regex.IsMatch(l, @"(?<![a-z0-9])stremio(?![a-z0-9])")) return "Stremio";
        if (System.Text.RegularExpressions.Regex.IsMatch(l, @"(?<![a-z0-9])jellyfin")) return "Jellyfin";
        if (System.Text.RegularExpressions.Regex.IsMatch(l, @"(?<![a-z0-9])plex(?:$|[^a-z0-9]|mediaplayer|htpc|desktop)")) return "Plex";
        if (System.Text.RegularExpressions.Regex.IsMatch(l, @"(?<![a-z0-9])netflix(?![a-z0-9])")) return "Netflix";
        if (System.Text.RegularExpressions.Regex.IsMatch(l, @"(?<![a-z0-9])(?:primevideo|amazonvideo)")) return "Prime Video";
        if (System.Text.RegularExpressions.Regex.IsMatch(l, @"(?<![a-z0-9])disney(?:plus|\+)?(?![a-z0-9])")) return "Disney+";
        if (l.Contains("zune") || l.Contains("media")) return "Media Player";
        // only where a word starts: a browser's id ends in a random hash that can hold the letters ("Vivaldi.Q7K2VLCAE…")
        if (System.Text.RegularExpressions.Regex.IsMatch(l, "(?<![a-z0-9])vlc")) return "VLC";
        return Plain(id);
    }

    /// <summary>The name an app without a friendly one goes by, from its ID. The app choice also knows a player by this, so a
    /// name saved before the player got a friendly one still counts (#2763).</summary>
    internal static string Plain(string id)
    {
        // a packaged app's family name ("Claude_pzs8sxrjxfjjc"): the name without its publisher hash
        var family = System.Text.RegularExpressions.Regex.Match(id.Split('!')[0], @"\A([^\\/_]+)_[a-z0-9]{13}\z");
        if (family.Success) return family.Groups[1].Value; // keep the publisher: two apps with the same suffix stay distinct for lyric offsets
        return Path.GetFileNameWithoutExtension(id.Split('!')[0]);
    }
}
