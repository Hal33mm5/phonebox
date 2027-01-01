using Xunit;
using PhoneBox.Agent;

namespace PhoneBox.Agent.Tests;

public sealed class VideoDetectorTests
{
    [Fact]
    public void PlayerNamesInBrowserHashesAreNotPlayers()
    {
        const string id = "Vivaldi.Q7K2MPVAEXAMPLEONLY234567Z";
        Assert.Equal("Vivaldi", MediaAppName.Friendly(id));
        Assert.Equal("music", VideoDetector.Classify("Vivaldi", id, "Song", "", "", 180000, null));
        Assert.Equal("Media Player", MediaAppName.Friendly("Microsoft.ZuneVideo_8wekyb3d8bbwe!Microsoft.ZuneVideo"));
    }

    [Theory]
    [InlineData("mpc-hc64.exe", "MPC-HC")]
    [InlineData("mpc-be64.exe", "MPC-BE")]
    [InlineData("PotPlayerMini64.exe", "PotPlayer")]
    [InlineData("mpv.exe", "mpv")]
    [InlineData("stremio.exe", "Stremio")]
    [InlineData("JellyfinMediaPlayer.exe", "Jellyfin")]
    [InlineData("Plex.exe", "Plex")]
    [InlineData("PlexHTPC.exe", "Plex")]
    [InlineData("PlexMediaPlayer.exe", "Plex")]
    [InlineData("Plexamp.exe", "Plexamp")]
    [InlineData("4DF9E0F8.Netflix_mcm4njqhnhss8!Netflix.App", "Netflix")]
    [InlineData("AmazonVideo.PrimeVideo_pwbj9vvecjh7j!App", "Prime Video")]
    [InlineData("Disney.37853FC22B2CE_6rarf9sa4v8jt!App", "Disney+")]
    [InlineData("Video.UI.exe", "Movies & TV")]
    [InlineData("Microsoft.ZuneVideo_8wekyb3d8bbwe!Microsoft.ZuneVideo", "Media Player")]
    [InlineData("Vivaldi.Q7K2MPVAEXAMPLEONLY234567Z", "Vivaldi")]
    public void MapsVideoPlayerNamesWithoutBreakingHashesOrMusicApps(string id, string expected) =>
        Assert.Equal(expected, MediaAppName.Friendly(id));

    [Theory]
    [InlineData("Chrome", "Artist - Song (Official Music Video) [4K]", 240000, null, "music")]
    [InlineData("Media Player", "Film.WEB-DL", 5400000, "music", "video")]
    [InlineData("VLC", "", 60000, "video", "video")]
    [InlineData("Media Player", "track.flac", 180000, "music", "music")]
    [InlineData("VLC", "Song (Extended Mix)", 180000, "music", "music")]
    [InlineData("Chrome", "Concert", 780000, "music", "music")]
    [InlineData("Media Player", "Concert", 780000, null, "video")]
    [InlineData("Chrome", "Film.1080p", 180000, "music", "video")]
    [InlineData("Chromium", "Film", 5400000, null, "video")]
    [InlineData("Browser", "Film", 5400000, null, "video")]
    [InlineData("Safari", "Film", 5400000, null, "video")]
    [InlineData("VLC", "Song", 180000, "music", "music")]
    [InlineData("VLC", "Movie", 5400000, "video", "video")]
    public void ClassifiesPlayback(string app, string title, long duration, string? hint, string expected) =>
        Assert.Equal(expected, VideoDetector.Classify(app, null, title, "", "", duration, hint));

    [Fact]
    public void KeepsStreamingSitesVideoAndTaggedVlcAudioMusic()
    {
        Assert.Equal("video", VideoDetector.Classify("VLC", "vlc", "Pilot - Netflix", "Studio", "Series", 180000, null));
        Assert.Equal("music", VideoDetector.Classify("VLC", "vlc", "Song", "Artist", "Album", 180000, null));
        Assert.Equal("video", VideoDetector.Classify("VLC", "vlc", "Movie", "", "", 5400000, null));
        Assert.Equal("video", VideoDetector.Classify("Other", "mpc-hc64.exe", "Movie", "", "", 5400000, null));
        Assert.Equal("music", VideoDetector.Classify("Plexamp", "Plexamp.exe", "Track", "Artist", "Album", 240000, null));
    }

    [Theory]
    [InlineData("Movie", "video", true)]
    [InlineData("film.mkv", null, true)]
    [InlineData("Song", null, false)]
    [InlineData("Live Concert", null, false)]
    [InlineData("Pilot - Netflix", null, false)]
    [InlineData("track.flac", "music", false)]
    public void ConfirmsVideoOnlyFromPlaybackTypeOrVideoExtension(string title, string? hint, bool expected) =>
        Assert.Equal(expected, VideoDetector.IsConfirmedVideo(title, hint));

    [Theory]
    [InlineData("file:///home/user/music/track.flac", "music")]
    [InlineData("file:///home/user/videos/movie.mkv", "video")]
    [InlineData("https://example.com/stream?id=1", null)]
    public void InfersPlaybackTypeFromMprisUrl(string url, string? expected) =>
        Assert.Equal(expected, MediaMonitor.PlaybackTypeHintFromUrl(url));

    [Fact]
    public void ClassifiesKdeBrowserIntegrationByRecoveredSourceId() =>
        Assert.Equal("video", VideoDetector.Classify("Browser", "firefox", "Film", "", "", 5400000, null));
}
