/*
 * ClipSheet's interface to FFmpeg: opens one video at a time and returns single frames as RGBA.
 * The file is read through the JavaScript callback Module.read and is never held in memory.
 *
 * SPDX-License-Identifier: LGPL-2.1-or-later
 *
 * cs_open returns 0 or one of these codes:
 *
 *   The app cannot handle this kind of file:
 *     AVERROR_DEMUXER_NOT_FOUND (-1296385272)  container not recognised
 *     AVERROR_STREAM_NOT_FOUND  (-1381258232)  no video track
 *     AVERROR_DECODER_NOT_FOUND (-1128613112)  unsupported video codec
 *   The kind of file is supported, but this one is damaged:
 *     AVERROR_INVALIDDATA       (-1094995529)  recognised but unreadable, e.g. an MP4 without its moov atom
 *   Neither says anything about the file:
 *     AVERROR(EIO)              (-29)          Module.read threw; the exception is in Module.readError
 *     AVERROR(ENOMEM)           (-48)          out of memory
 */
#include <emscripten.h>
#include <inttypes.h>
#include <libavcodec/avcodec.h>
#include <libavformat/avformat.h>
#include <libavutil/display.h>
#include <libavutil/pixdesc.h>
#include <libswscale/swscale.h>
#include <math.h>
#include <stdio.h>
#include <string.h>

#define IO_BUFFER (256 * 1024)
#define MAX_SIDE 16384
/*
 * How far one search reads without getting a single frame, so that a damaged file of 10 GB is not read to its end:
 *   MAX_TRIES   video packets and read errors. Decode errors get no lower limit of their own, because a healthy
 *               decoder also reports them until the first keyframe. 3000 are 50 s at 60 fps, far more than the usual
 *               distance between keyframes.
 *   MAX_PACKETS total size of those packets in bytes: 20 s at 100 Mbit/s.
 *   MAX_GAP     bytes read for a single video packet: an uncompressed 8K frame has 133 MB. Tracks are interleaved much
 *               more closely than that.
 * A healthy file that exceeds a limit after a seek is not lost: cs_frame tries again from an earlier position, and at
 * the start of the file the first packet is a keyframe.
 */
#define MAX_TRIES 3000
#define MAX_PACKETS (256 * 1024 * 1024)
#define MAX_GAP (160 * 1024 * 1024)
/* Seconds past the target after which the search for a frame ends */
#define SEARCH_AHEAD 30
/*
 * Seconds up to which decoding on is taken to be no slower than a seek, whatever the index says: a seek has to decode
 * from a keyframe, too, and those are usually 1 to 10 s apart
 */
#define SHORT_STEP 2

static struct {
    int64_t size, position;
    int64_t budget; /* bytes until io_read pretends the file ends */
    int read_failed;
    AVIOContext *io;
    AVFormatContext *format;
    AVStream *stream;
    AVStream *audio; /* only for its codec name */
    AVCodecContext *decoder;
    int draining, is_avi, is_mov;
    AVPacket *packet;
    AVFrame *frame; /* the best frame so far */
    AVFrame *next;  /* the frame just decoded */
    struct SwsContext *scaler;
    uint8_t *rgba;
    unsigned rgba_size;
    int64_t start; /* timestamp of the first frame, in stream time base */
    double duration;
    int64_t indexed;  /* AVI: last timestamp in the index of the file itself, see scan */
    int entries;      /* number of index entries after opening */
    int resumable;    /* cs.frame is the last frame that the decoder gave, and nothing was lost since */
    int64_t shown;    /* if so, its timestamp */
    int64_t sent;     /* and the dts of the last packet sent */
} cs;

static int frame_error; /* see cs_error */

/* Returns the number of bytes, 0 at the end of the file, -1 if the callback threw */
EM_JS(int, js_read, (uint8_t *target, double offset, int length), {
    try {
        const data = Module.read(offset, length).subarray(0, length);
        HEAPU8.set(data, target);
        return data.length;
    } catch (error) {
        Module.readError = error ?? new Error('read failed');
        return -1;
    }
})

EM_JS(void, js_clear_error, (void), { Module.readError = null; })

static int io_read(void *opaque, uint8_t *buffer, int length)
{
    int count;

    if (cs.position >= cs.size || cs.budget <= 0)
        return AVERROR_EOF;
    count = js_read(buffer, (double)cs.position, length);
    if (count < 0) {
        cs.read_failed = 1;
        return AVERROR(EIO);
    }
    cs.position += count;
    cs.budget -= count;
    return count ? count : AVERROR_EOF;
}

static int64_t io_seek(void *opaque, int64_t offset, int whence)
{
    whence &= ~AVSEEK_FORCE;
    if (whence == AVSEEK_SIZE)
        return cs.size;
    if (whence == SEEK_CUR)
        offset += cs.position;
    else if (whence == SEEK_END)
        offset += cs.size;
    if (offset < 0)
        return AVERROR(EINVAL);
    return cs.position = offset;
}

static void clear_read_error(void)
{
    js_clear_error();
    cs.read_failed = 0;
    if (cs.io)
        cs.io->error = cs.io->eof_reached = 0;
}

static int64_t to_ticks(double seconds)
{
    return cs.start + llrint(seconds / av_q2d(cs.stream->time_base));
}

/* For files that do not state their duration: extrapolates from the bytes per second at the start */
static double estimate_duration(void)
{
    int64_t first_ts = AV_NOPTS_VALUE, last_ts = 0, first_pos = 0, last_pos = 0;

    for (int i = 0; i < 1000 && av_read_frame(cs.format, cs.packet) >= 0; i++) {
        if (cs.packet->stream_index == cs.stream->index && cs.packet->dts != AV_NOPTS_VALUE && cs.packet->pos >= 0) {
            if (first_ts == AV_NOPTS_VALUE) {
                first_ts = cs.packet->dts;
                first_pos = cs.packet->pos;
            }
            last_ts = cs.packet->dts;
            last_pos = cs.packet->pos;
        }
        av_packet_unref(cs.packet);
    }
    if (last_pos <= first_pos || last_ts <= first_ts)
        return 0;
    return (last_ts - first_ts) * av_q2d(cs.stream->time_base) * cs.size / (last_pos - first_pos);
}

static double find_duration(void)
{
    if (cs.stream->duration != AV_NOPTS_VALUE && cs.stream->duration > 0)
        return cs.stream->duration * av_q2d(cs.stream->time_base);
    if (cs.format->duration != AV_NOPTS_VALUE && cs.format->duration > 0)
        return (double)cs.format->duration / AV_TIME_BASE;
    return estimate_duration();
}

EMSCRIPTEN_KEEPALIVE void cs_close(void)
{
    sws_freeContext(cs.scaler);
    av_freep(&cs.rgba);
    av_frame_free(&cs.frame);
    av_frame_free(&cs.next);
    av_packet_free(&cs.packet);
    avcodec_free_context(&cs.decoder);
    avformat_close_input(&cs.format);
    if (cs.io)
        av_freep(&cs.io->buffer);
    avio_context_free(&cs.io);
    memset(&cs, 0, sizeof(cs));
}

static int open_video(void)
{
    const AVInputFormat *input = NULL;
    const AVCodec *codec = NULL;
    uint8_t *buffer;
    int ret;

    if (!(buffer = av_malloc(IO_BUFFER)))
        return AVERROR(ENOMEM);
    if (!(cs.io = avio_alloc_context(buffer, IO_BUFFER, 0, NULL, io_read, NULL, io_seek))) {
        av_free(buffer);
        return AVERROR(ENOMEM);
    }
    cs.packet = av_packet_alloc();
    cs.frame = av_frame_alloc();
    cs.next = av_frame_alloc();
    cs.format = avformat_alloc_context();
    if (!cs.packet || !cs.frame || !cs.next || !cs.format)
        return AVERROR(ENOMEM);

    /* Probing separately tells an unknown container from a damaged one */
    if ((ret = av_probe_input_buffer2(cs.io, &input, NULL, NULL, 0, 0)) < 0)
        return ret == AVERROR(ENOMEM) ? ret : AVERROR_DEMUXER_NOT_FOUND;
    cs.is_avi = !strcmp(input->name, "avi");
    cs.is_mov = !strncmp(input->name, "mov,", 4);
    cs.format->pb = cs.io;
    if ((ret = avformat_open_input(&cs.format, NULL, input, NULL)) < 0)
        return ret;
    if (cs.is_avi) {
        AVStream *stream;
        int count;
        /*
         * An AVI seek starts at the nearest known packet of all tracks. In a file without an index only this first look
         * would note audio packets, and every seek would start at the beginning of the file.
         */
        for (unsigned i = 0; i < cs.format->nb_streams; i++)
            if (cs.format->streams[i]->codecpar->codec_type == AVMEDIA_TYPE_AUDIO)
                cs.format->streams[i]->discard = AVDISCARD_ALL;
        cs.indexed = INT64_MIN;
        ret = av_find_best_stream(cs.format, AVMEDIA_TYPE_VIDEO, -1, -1, NULL, 0);
        stream = ret < 0 ? NULL : cs.format->streams[ret];
        if (stream && (count = avformat_index_get_entries_count(stream)) > 0)
            cs.indexed = avformat_index_get_entry(stream, count - 1)->timestamp;
    }
    if ((ret = avformat_find_stream_info(cs.format, NULL)) < 0)
        return ret;

    if ((ret = av_find_best_stream(cs.format, AVMEDIA_TYPE_VIDEO, -1, -1, &codec, 0)) < 0)
        return ret;
    cs.stream = cs.format->streams[ret];
    if (cs.stream->disposition & AV_DISPOSITION_ATTACHED_PIC) /* cover art */
        return AVERROR_STREAM_NOT_FOUND;
    if (cs.stream->codecpar->width <= 0 || cs.stream->codecpar->height <= 0)
        return AVERROR_INVALIDDATA;
    for (unsigned i = 0; i < cs.format->nb_streams; i++) {
        AVStream *stream = cs.format->streams[i];
        if (stream != cs.stream)
            stream->discard = AVDISCARD_ALL;
        /* av_find_best_stream skips audio whose sample rate is unknown, which it often is without audio decoders */
        if (!cs.audio && stream->codecpar->codec_type == AVMEDIA_TYPE_AUDIO)
            cs.audio = stream;
    }

    if (!(cs.decoder = avcodec_alloc_context3(codec)))
        return AVERROR(ENOMEM);
    if ((ret = avcodec_parameters_to_context(cs.decoder, cs.stream->codecpar)) < 0)
        return ret;
    cs.decoder->pkt_timebase = cs.stream->time_base;
    cs.decoder->thread_count = 1;
    if ((ret = avcodec_open2(cs.decoder, codec, NULL)) < 0)
        return ret;

    if (cs.stream->start_time != AV_NOPTS_VALUE)
        cs.start = cs.stream->start_time;
    else if (cs.format->start_time != AV_NOPTS_VALUE)
        cs.start = av_rescale_q(cs.format->start_time, AV_TIME_BASE_Q, cs.stream->time_base);
    cs.duration = find_duration();
    cs.entries = avformat_index_get_entries_count(cs.stream);
    return 0;
}

/* Opens a video and closes the previous one. A failed call leaves nothing open. */
EMSCRIPTEN_KEEPALIVE int cs_open(double size)
{
    int ret;

    cs_close();
    clear_read_error();
    av_log_set_level(AV_LOG_QUIET);
    cs.size = (int64_t)size;
    cs.budget = INT64_MAX;
    ret = open_video();
    if (ret >= 0 && !cs.read_failed)
        return 0;
    /* FFmpeg also uses EIO for damaged files, so the flag decides */
    if (cs.read_failed)
        ret = AVERROR(EIO);
    else if (ret == AVERROR(EIO))
        ret = AVERROR_INVALIDDATA;
    cs_close();
    switch (ret) {
    case AVERROR_DEMUXER_NOT_FOUND:
    case AVERROR_STREAM_NOT_FOUND:
    case AVERROR_DECODER_NOT_FOUND:
    case AVERROR(EIO):
    case AVERROR(ENOMEM):
        return ret;
    default:
        return AVERROR_INVALIDDATA;
    }
}

/*
 * Returns JSON, valid until the next call, or 0 if no video is open. Width and height are the display size: pixel
 * aspect ratio and rotation are applied. The caller has to turn the frames clockwise by `rotation` degrees
 * (0, 90, 180 or 270). A duration or fps of 0 means unknown.
 */
EMSCRIPTEN_KEEPALIVE const char *cs_info(void)
{
    static char json[256];
    const AVPacketSideData *matrix;
    AVRational aspect, rate;
    double width, height, angle = 0;
    char audio[64] = "null";
    int rotation;

    if (!cs.decoder)
        return NULL;

    width = cs.stream->codecpar->width;
    height = cs.stream->codecpar->height;
    aspect = av_guess_sample_aspect_ratio(cs.format, cs.stream, NULL);
    /* Anything beyond 10:1 is a broken header */
    if (aspect.num > 0 && aspect.den > 0 && av_q2d(aspect) > 0.1 && av_q2d(aspect) < 10)
        width = fmax(1, width * av_q2d(aspect));

    matrix = av_packet_side_data_get(cs.stream->codecpar->coded_side_data, cs.stream->codecpar->nb_coded_side_data,
                                     AV_PKT_DATA_DISPLAYMATRIX);
    if (matrix && matrix->size >= 9 * sizeof(int32_t))
        angle = av_display_rotation_get((const int32_t *)matrix->data);
    /* FFmpeg counts counterclockwise */
    rotation = isnan(angle) ? 0 : ((int)lrint(-angle / 90) * 90 + 360) % 360;
    if (rotation % 180)
        FFSWAP(double, width, height);

    rate = av_guess_frame_rate(cs.format, cs.stream, NULL);
    if (cs.audio)
        snprintf(audio, sizeof(audio), "\"%s\"", avcodec_get_name(cs.audio->codecpar->codec_id));

    snprintf(json, sizeof(json),
             "{\"duration\":%.6f,\"width\":%ld,\"height\":%ld,\"rotation\":%d,\"codec\":\"%s\",\"fps\":%.3f,"
             "\"audioCodec\":%s}",
             cs.duration, lrint(width), lrint(height), rotation, avcodec_get_name(cs.stream->codecpar->codec_id),
             rate.num > 0 && rate.den > 0 ? av_q2d(rate) : 0, audio);
    return json;
}

/* Decodes one frame into cs.next. Gives up once packets lie beyond `limit` or too much was read without a frame. */
static int next_frame(int64_t limit)
{
    int64_t bytes = 0;

    cs.budget = MAX_GAP;
    for (int tries = 0; tries < MAX_TRIES && bytes < MAX_PACKETS;) {
        int ret = avcodec_receive_frame(cs.decoder, cs.next);
        if (ret >= 0 || ret == AVERROR_EOF || ret == AVERROR(ENOMEM))
            return ret;
        if (cs.draining) {
            tries++;
            continue;
        }

        /* Bad packets and read errors are skipped */
        ret = av_read_frame(cs.format, cs.packet);
        if (cs.read_failed || ret == AVERROR(ENOMEM)) {
            av_packet_unref(cs.packet);
            return cs.read_failed ? AVERROR(EIO) : ret;
        }
        if (ret == AVERROR_EOF) {
            avcodec_send_packet(cs.decoder, NULL);
            cs.draining = 1;
        } else if (ret < 0) {
            tries++;
        } else if (cs.packet->stream_index == cs.stream->index) {
            int beyond = cs.packet->dts != AV_NOPTS_VALUE && cs.packet->dts > limit;
            tries++;
            bytes += cs.packet->size;
            cs.budget = MAX_GAP;
            cs.sent = cs.packet->dts;
            ret = beyond ? AVERROR_EOF : avcodec_send_packet(cs.decoder, cs.packet);
            if (beyond || ret == AVERROR(ENOMEM)) {
                av_packet_unref(cs.packet);
                return ret;
            }
        }
        av_packet_unref(cs.packet);
    }
    return AVERROR_EOF;
}

/*
 * FFmpeg notes the position of every AVI packet that it reads, but a seek past the last one ends there, and everything
 * from there on would have to be decoded. So this reads on up to `target` without decoding: once per file in total.
 * Returns 1 if the position in the file has changed.
 */
static int scan(int64_t target)
{
    int count = avformat_index_get_entries_count(cs.stream);
    const AVIndexEntry *last = count > 0 ? avformat_index_get_entry(cs.stream, count - 1) : NULL;
    int ret;

    if (cs.duration > 0)
        target = FFMIN(target, to_ticks(cs.duration) - 1);
    if (!cs.is_avi || !last || last->timestamp >= target)
        return 0;
    cs.budget = MAX_GAP;
    if (av_seek_frame(cs.format, cs.stream->index, last->timestamp, AVSEEK_FLAG_ANY) < 0)
        return 1;
    while ((ret = av_read_frame(cs.format, cs.packet)) >= 0) {
        int is_video = cs.packet->stream_index == cs.stream->index;
        int64_t dts = cs.packet->dts;
        av_packet_unref(cs.packet);
        if (is_video && dts >= target)
            break;
        if (is_video)
            cs.budget = MAX_GAP;
    }
    if (ret == AVERROR(ENOMEM))
        frame_error = ret;
    return 1;
}

/* Whether decoding on from the last frame gets to `target` about as fast as a seek, which needs a keyframe */
static int can_resume(int64_t target)
{
    int count = avformat_index_get_entries_count(cs.stream);
    int key = av_index_search_timestamp(cs.stream, target, AVSEEK_FLAG_BACKWARD);
    /*
     * Only an index without gaps proves that there is no keyframe in between:
     *   AVI      has an entry for each packet, after `scan` up to the target.
     *   MP4/MOV  has all entries from the header. With fragments it grows, in any order, and can have gaps.
     *   Others   e.g. MPEG-TS and ASF only note the places that a search has visited.
     */
    int complete = (cs.is_avi || (cs.is_mov && count == cs.entries)) && count > 0 &&
                   avformat_index_get_entry(cs.stream, count - 1)->timestamp >= target;

    if (!cs.resumable || target <= cs.shown || (!complete && target - cs.shown > to_ticks(SHORT_STEP) - cs.start))
        return 0;
    return key < 0 || avformat_index_get_entry(cs.stream, key)->timestamp <= cs.shown;
}

static int seek(double seconds)
{
    /* Seeks go by decoding time, which begins before the first frame is shown, so aim well before the start */
    int64_t ticks = to_ticks(seconds > 0 ? seconds : -10);
    int ret;

    /* Without an index some demuxers have to read up to the target */
    cs.budget = INT64_MAX;
    ret = av_seek_frame(cs.format, cs.stream->index, ticks, AVSEEK_FLAG_BACKWARD);

    /* Some demuxers find nothing before the first index entry */
    if (ret < 0 && seconds <= 0)
        ret = av_seek_frame(cs.format, cs.stream->index, ticks, 0);
    if (ret < 0) {
        double part = cs.duration > 0 ? av_clipd(seconds / cs.duration, 0, 1) : 0;
        ret = av_seek_frame(cs.format, cs.stream->index, (int64_t)(part * cs.size), AVSEEK_FLAG_BYTE);
    }
    avcodec_flush_buffers(cs.decoder);
    cs.draining = 0;
    return ret;
}

/*
 * Decodes from the current position to the first frame at or after `target` and leaves it, or the last one before the
 * end of the file, in cs.frame. With `resume`, cs.frame is already the frame at `position`.
 * Returns 1 if there is one, 0 if there is none or if the seek to `position` landed too late, or
 * AVERROR(EIO) or AVERROR(ENOMEM).
 */
static int decode_to(int64_t target, int64_t position, int from_start, int resume)
{
    int64_t second = to_ticks(1) - cs.start, ts = position, previous = position;
    int found = resume, ret;

    while ((ret = next_frame(from_start && !found ? INT64_MAX : target + SEARCH_AHEAD * second)) >= 0) {
        /* AVI only counts packets. pkt_dts is that of the last packet sent, which is ahead by the decoder's delay. */
        if (cs.is_avi && cs.next->pkt_dts != AV_NOPTS_VALUE)
            ts = cs.next->pkt_dts - cs.decoder->has_b_frames * cs.next->duration;
        else if (!cs.is_avi && cs.next->best_effort_timestamp != AV_NOPTS_VALUE)
            ts = cs.next->best_effort_timestamp;
        else if (found)
            ts += cs.next->duration;
        if (!found && ts > target && !from_start)
            return 0;
        /* Without an index all AVI packets but those of MPEG-4 count as keyframes. The picture would be broken. */
        if (!found && !from_start && cs.is_avi && ts > cs.indexed &&
            (cs.next->pict_type == AV_PICTURE_TYPE_P || cs.next->pict_type == AV_PICTURE_TYPE_B))
            continue;
        /* Damaged part: the frame before the gap can be closer than the one after it */
        if (found && ts - target > second && target - previous < ts - target)
            return 1;
        FFSWAP(AVFrame *, cs.frame, cs.next);
        found = 1;
        previous = ts;
        if (ts >= target) {
            cs.resumable = 1;
            cs.shown = ts;
            return 1;
        }
    }
    return ret == AVERROR_EOF ? found : ret;
}

static uint8_t *to_rgba(int width, int height)
{
    const AVFrame *frame = cs.frame;
    const char *format = av_get_pix_fmt_name(frame->format);
    int space = frame->colorspace, *inverse, *table;
    int full_range, ignored, target_range, brightness, contrast, saturation;
    uint8_t *planes[4] = { NULL };
    int strides[4] = { width * 4 };
    int ret;

    cs.scaler = sws_getCachedContext(cs.scaler, frame->width, frame->height, frame->format, width, height,
                                     AV_PIX_FMT_RGBA, SWS_BICUBIC, NULL, NULL, NULL);
    /* The padding is for scalers that write whole vectors */
    av_fast_malloc(&cs.rgba, &cs.rgba_size, (size_t)width * height * 4 + 64);
    if (!cs.scaler || !cs.rgba) {
        if (!cs.rgba || sws_isSupportedInput(frame->format))
            frame_error = AVERROR(ENOMEM);
        return NULL;
    }

    /* Untagged video: the usual guess, HD is BT.709 */
    if (space == AVCOL_SPC_UNSPECIFIED)
        space = frame->height >= 720 ? AVCOL_SPC_BT709 : AVCOL_SPC_SMPTE170M;
    /* From the frame, not from the cached scaler, which still has the range of the frame before */
    full_range = frame->color_range == AVCOL_RANGE_JPEG || !strncmp(format, "yuvj", 4) ||
                 (frame->color_range == AVCOL_RANGE_UNSPECIFIED && !strncmp(format, "gray", 4));
    if (sws_getColorspaceDetails(cs.scaler, &inverse, &ignored, &table, &target_range, &brightness, &contrast,
                                 &saturation) >= 0)
        sws_setColorspaceDetails(cs.scaler, sws_getCoefficients(space), full_range, table, target_range, brightness,
                                 contrast, saturation);

    planes[0] = cs.rgba;
    ret = sws_scale(cs.scaler, (const uint8_t *const *)frame->data, frame->linesize, 0, frame->height, planes, strides);
    if (ret < 0)
        frame_error = ret;
    if (ret <= 0)
        return NULL;
    return cs.rgba;
}

/*
 * Returns the frame at `seconds` after the start of the video as RGBA, scaled to exactly width x height and not
 * rotated. Times past the end give the last frame. The pointer is valid until the next cs_frame, cs_open or cs_close.
 * Times in ascending order are the fastest. An AVI without an index is then read once or twice in total if FFmpeg can
 * tell its keyframes, i.e. for MPEG-4. With other codecs each frame more than SHORT_STEP after the one before is searched
 * anew, and the cost of that depends on the distance between keyframes, not on the size of the file.
 * Returns 0 if there is no frame. Module.readError tells whether Module.read threw, cs_error whether memory ran out.
 */
EMSCRIPTEN_KEEPALIVE uint8_t *cs_frame(double seconds, int width, int height)
{
    int64_t target;
    int moved, resume, ret = 0;

    clear_read_error();
    frame_error = 0;
    if (!cs.decoder || width <= 0 || height <= 0 || width > MAX_SIDE || height > MAX_SIDE)
        return NULL;
    /* NaN becomes 0; the upper bound keeps the ticks within 64 bits */
    seconds = seconds > 0 ? FFMIN(seconds, 1e8) : 0;
    target = to_ticks(seconds);

    moved = scan(target);
    resume = !cs.read_failed && !frame_error && can_resume(target);
    cs.resumable = 0;
    if (resume) {
        /* A scan leaves the decoder alone: go back to the packet that it needs next */
        if (moved)
            ret = av_seek_frame(cs.format, cs.stream->index, cs.sent + 1, AVSEEK_FLAG_ANY);
        if (ret >= 0)
            ret = decode_to(target, cs.shown, 0, 1);
        if (ret == AVERROR(ENOMEM))
            frame_error = ret;
        if (ret > 0)
            return to_rgba(width, height);
    }
    if (cs.read_failed || frame_error)
        return NULL;

    /* Without a usable index a seek can land after the target: start 1, 4, 16... seconds earlier */
    for (double back = 0;; back = back ? back * 4 : 1) {
        double from = seconds - back;
        ret = seek(from);

        if (!cs.read_failed && ret >= 0)
            ret = decode_to(target, to_ticks(FFMAX(from, 0)), from <= 0, 0);
        else if (ret != AVERROR(ENOMEM))
            ret = 0;
        if (ret == AVERROR(ENOMEM))
            frame_error = ret;
        if (cs.read_failed || ret < 0 || (ret == 0 && from <= 0))
            return NULL;
        if (ret > 0)
            return to_rgba(width, height);
    }
}

/* After cs_frame returned 0: AVERROR(ENOMEM) if memory ran out, e.g. for a huge frame, 0 or another FFmpeg error */
EMSCRIPTEN_KEEPALIVE int cs_error(void)
{
    return frame_error;
}
