using System.Text.RegularExpressions;

namespace PhoneBox.Agent;

/// <summary>
/// Cross-platform classifier that distinguishes video playback from music for Now playing's optional video mode.
/// </summary>
public static partial class VideoDetector
{
    private static readonly HashSet<string> MusicApps = new(StringComparer.OrdinalIgnoreCase)
    {
        "Spotify", "Apple Music", "YouTube Music", "Tidal", "Deezer", "SoundCloud",
        "foobar2000", "MusicBee", "AIMP", "Winamp", "Internet Radio", "Sonos", "Qobuz",
    };

    private static readonly HashSet<string> VideoApps = new(StringComparer.OrdinalIgnoreCase)
    {
        "VLC", "mpv", "MPC-HC", "MPC-BE", "PotPlayer", "KMPlayer", "GOM", "Stremio",
        "Plex", "Jellyfin", "Emby", "Kodi", "Netflix", "Disney+", "Prime Video",
        "HBO", "Max", "Apple TV", "Crunchyroll", "Movies & TV", "Infuse", "IINA",
    };

    private static readonly HashSet<string> BrowserApps = new(StringComparer.OrdinalIgnoreCase)
    {
        "Chrome", "Chromium", "Edge", "Firefox", "Zen", "Brave", "Opera", "Vivaldi", "Safari", "Browser", "YouTube", "Media Player",
    };

    internal static bool HasAudioExtension(string text) => !string.IsNullOrWhiteSpace(text) && AudioExtRx().IsMatch(text);
    internal static bool HasVideoExtension(string text) => !string.IsNullOrWhiteSpace(text) && VideoExtRx().IsMatch(text);

    /// <summary>
    /// True only when the OS explicitly reports video playback or the title ends with a video file extension.
    /// Used for <see cref="MediaSnapshot.NotMusic"/> so lyrics are never suppressed by a heuristic guess.
    /// </summary>
    public static bool IsConfirmedVideo(string title, string? playbackTypeHint) =>
        string.Equals(playbackTypeHint, "video", StringComparison.OrdinalIgnoreCase)
        || HasVideoExtension(title);

    /// <summary>Returns "video" or "music" for a media reading.</summary>
    public static string Classify(
        string app,
        string? sourceId,
        string title,
        string artist,
        string album,
        long durMs,
        string? playbackTypeHint,
        bool notMusic = false,
        string? subtitle = null)
    {
        var combined = string.IsNullOrWhiteSpace(subtitle) ? title : $"{title} {subtitle}";
        var hasVideoExt = VideoExtRx().IsMatch(title);
        var hasAudioExt = AudioExtRx().IsMatch(title);
        var hasEpisode = HasEpisodeToken(combined);
        var hasReleaseTags = VideoReleaseRx().IsMatch(combined);
        var hasSiteSuffix = StreamingSiteSuffixRx().IsMatch(combined);

        // 1. Explicit music apps stay music unless it is literally a video episode file.
        if (MusicApps.Contains(app) || IsMusicSourceId(sourceId))
            return (hasVideoExt && hasEpisode) ? "video" : "music";

        // 2. Dedicated video apps (except when VLC/mpv plays a local audio file, reports explicit music playbackType,
        // or carries tagged track metadata with no platform hint — keeping tagged audio eligible for lyrics).
        if (VideoApps.Contains(app) || IsVideoSourceId(sourceId) || notMusic)
        {
            if (hasAudioExt && !hasVideoExt && !hasEpisode) return "music";
            if (string.Equals(playbackTypeHint, "music", StringComparison.OrdinalIgnoreCase) && !hasVideoExt && !hasEpisode && !hasReleaseTags)
                return "music";
            if (playbackTypeHint is null && !hasVideoExt && !hasEpisode && !hasReleaseTags && !hasSiteSuffix && !notMusic
                && !string.IsNullOrWhiteSpace(artist) && !string.IsNullOrWhiteSpace(album)
                && durMs is > 0 and < 15 * 60_000
                && IsMixedMediaPlayer(app, sourceId))
                return "music";
            return "video";
        }

        // 3. Strong title/filename video signals (covers browsers & generic Media Player).
        if (hasVideoExt || hasEpisode)
            return "video";

        // 4. YouTube / browser music guard: keep music videos, Topic channels and lyric videos as music.
        var isMusicOnWeb = MusicArtistRx().IsMatch(artist ?? "")
            || MusicTitleRx().IsMatch(title);
        if (isMusicOnWeb && durMs is > 0 and < 10 * 60_000)
            return "music";

        if (hasReleaseTags || hasSiteSuffix) return "video";

        // 5. OS-reported playback type (Windows GSMTC).
        if (string.Equals(playbackTypeHint, "video", StringComparison.OrdinalIgnoreCase))
            return isMusicOnWeb && durMs is > 0 and < 8 * 60_000 ? "music" : "video";

        if (hasAudioExt || string.Equals(playbackTypeHint, "music", StringComparison.OrdinalIgnoreCase))
            return "music";

        // 6. Browser / Media Player long-form heuristic.
        if ((BrowserApps.Contains(app) || IsBrowserSourceId(sourceId)) && durMs >= 12 * 60_000 && string.IsNullOrWhiteSpace(album))
            return "video";

        return "music";
    }

    private static bool IsMusicSourceId(string? id)
    {
        if (string.IsNullOrWhiteSpace(id)) return false;
        var l = id.ToLowerInvariant();
        return l.Contains("spotify") || l.Contains("applemusic") || l.Contains("youtubemusic")
            || l.Contains("tidal") || l.Contains("deezer") || l.Contains("soundcloud")
            || l.Contains("foobar2000") || l.Contains("musicbee");
    }

    private static bool IsVideoSourceId(string? id)
    {
        if (string.IsNullOrWhiteSpace(id)) return false;
        return VideoSourceRx().IsMatch(id);
    }

    private static bool IsMixedMediaPlayer(string app, string? sourceId) =>
        string.Equals(app, "VLC", StringComparison.OrdinalIgnoreCase)
        || string.Equals(app, "mpv", StringComparison.OrdinalIgnoreCase)
        || (!string.IsNullOrWhiteSpace(sourceId) && MixedMediaSourceRx().IsMatch(sourceId));

    [GeneratedRegex(@"(?<![a-z0-9])(?:vlc|mpv)(?![a-z0-9])", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)]
    private static partial Regex MixedMediaSourceRx();

    private static bool IsBrowserSourceId(string? id) =>
        !string.IsNullOrWhiteSpace(id) && BrowserSourceRx().IsMatch(id);

    [GeneratedRegex(@"(?<![a-z0-9])(?:chrome|chromium|firefox|edge|msedge|brave|vivaldi|opera|safari|zen)(?![a-z0-9])", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)]
    private static partial Regex BrowserSourceRx();

    // Match player identities at token boundaries, never inside a random browser app-ID hash.
    [GeneratedRegex(@"(?<![a-z0-9])(?:zunevideo|video\.ui|mpv|mpc-hc(?:64)?|mpc-be(?:64)?|potplayer(?:mini(?:64)?)?|stremio|jellyfin(?:mediaplayer)?|plex(?:mediaplayer|htpc|desktop)?|netflix|disney(?:plus)?|primevideo|amazonvideo|crunchyroll|infuse|iina|kmplayer|gomplayer|vlc)(?![a-z0-9])", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)]
    private static partial Regex VideoSourceRx();

    private static bool HasEpisodeToken(string text) =>
        SeasonEpRx().IsMatch(text)
        || AltEpRx().IsMatch(text)
        || LongSeasonEpRx().IsMatch(text)
        || ArabicEpRx().IsMatch(text)
        || StandaloneEpRx().IsMatch(text);

    [GeneratedRegex(@"\.(mkv|mp4|avi|mov|webm|m4v|ts|wmv|flv|mpg|mpeg)\s*$", RegexOptions.IgnoreCase)]
    private static partial Regex VideoExtRx();

    [GeneratedRegex(@"\.(mp3|flac|wav|ogg|opus|aac|m4a|wma|alac)\s*$", RegexOptions.IgnoreCase)]
    private static partial Regex AudioExtRx();

    [GeneratedRegex(@"(?:^|[\s._\-\(\[])S(?<s>\d{1,2})[\s._\-]*E(?<e>\d{1,3})(?:[\s\-]*E(?<ee>\d{1,3}))?(?=$|[\s._\-\)\]:,])", RegexOptions.IgnoreCase)]
    private static partial Regex SeasonEpRx();

    [GeneratedRegex(@"(?:^|[\s._\-])(?<s>\d{1,2})x(?<e>\d{2,3})(?=$|[\s._\-\)\]:,])", RegexOptions.IgnoreCase)]
    private static partial Regex AltEpRx();

    [GeneratedRegex(@"\b(?:Season|Staffel|Saison|Temporada)\s*(?<s>\d{1,2})\s*[\-,:·\s]+\s*(?:Episode|Ep\.?|Folge|Cap\.?)\s*(?<e>\d{1,3})\b", RegexOptions.IgnoreCase)]
    private static partial Regex LongSeasonEpRx();

    [GeneratedRegex(@"(?:الموسم\s*(?<s>\d{1,2}).*?)?(?:الحلقة\s*(?<e>\d{1,3}))", RegexOptions.IgnoreCase)]
    private static partial Regex ArabicEpRx();

    [GeneratedRegex(@"(?:^|[\s._\-])(?:Ep(?:isode)?\.?\s*)(?<e>\d{1,3})(?=$|[\s._\-\)\]:,])", RegexOptions.IgnoreCase)]
    private static partial Regex StandaloneEpRx();

    // Audio codecs and edition labels are useful for cleanup but do not identify video.
    [GeneratedRegex(@"\b(2160p|1080p|720p|480p|360p|4K|UHD|Blu[\s.\-]?Ray|BDRip|BRRip|WEB[\s.\-]?DL|WEBRip|HDRip|DVDRip|HDTV|x264|x265|H\.?264|H\.?265|HEVC|AV1|Dolby[\s.\-]?Vision)\b", RegexOptions.IgnoreCase)]
    private static partial Regex VideoReleaseRx();

    [GeneratedRegex(@"\s*[-–—|]\s*(?:Netflix|Disney\+|Prime Video|Amazon Prime|HBO Max|Max|Apple TV\+?|Crunchyroll|Plex|Jellyfin|Emby|Stremio|Shahid|Watch\s*It|Hulu|Paramount\+?|Peacock)\s*$", RegexOptions.IgnoreCase)]
    private static partial Regex StreamingSiteSuffixRx();

    [GeneratedRegex(@"(-\s*Topic$|VEVO$)", RegexOptions.IgnoreCase)]
    private static partial Regex MusicArtistRx();

    [GeneratedRegex(@"\b(official\s+(?:music\s+)?video|official\s+audio|lyric(?:s|\s+video)|visualizer|audio\s+only)\b", RegexOptions.IgnoreCase)]
    private static partial Regex MusicTitleRx();
}
