/* The Play screen's Game Boy Advance core: mGBA (https://mgba.io, MPL-2.0) built for WebAssembly without threads, and
 * this small API for the Play screen's worker. It loads a ROM and a save from memory the worker filled, runs one frame
 * at a time, and hands back the screen, the sound, the save exactly as the game writes it, and pointers into the GBA's
 * RAM so the Coach can read the party and the battle without copying anything. Build it with emu/build.sh. */
#include <mgba/core/config.h>
#include <mgba/core/core.h>
#include <mgba/core/interface.h>
#include <mgba/core/log.h>
#include <mgba/gba/core.h>
#include <mgba/internal/gba/gba.h>
#include <mgba/internal/gba/savedata.h>
#include <mgba-util/audio-buffer.h>
#include <mgba-util/vfs.h>

#include <stdarg.h>
#include <stdlib.h>
#include <string.h>

#define EXPORT(name) __attribute__((export_name(#name)))

enum {
	SCREEN_W = 240,
	SCREEN_H = 160,
	SAVE_MAX = 0x20000, /* 128 KiB, the biggest GBA save (Flash 1M), which Radical Red uses */
	AUDIO_MAX = 0x1000, /* stereo sample pairs held between reads: several frames' worth */
};

static struct mCore* core;
static uint8_t* romData;
static mColor screen[SCREEN_W * SCREEN_H];
static uint8_t saveData[SAVE_MAX];
static int16_t audioOut[AUDIO_MAX * 2];
static unsigned savesSettled;
static unsigned errorsLogged;
static unsigned framesEnded;
static struct mCoreCallbacks callbacks;

/* mGBA settles a save some frames after the game's last write to it; each settled save is one the Coach backs up. */
static void _savedataUpdated(void* context) {
	(void) context;
	++savesSettled;
}

static void _videoFrameEnded(void* context) {
	(void) context;
	++framesEnded;
}

/* Quiet: count errors, print nothing. */
static void _log(struct mLogger* logger, int category, enum mLogLevel level, const char* format, va_list args) {
	(void) logger;
	(void) category;
	(void) format;
	(void) args;
	if (level & (mLOG_FATAL | mLOG_ERROR)) {
		++errorsLogged;
	}
}
static struct mLogger logger = { .log = _log };

EXPORT(emu_alloc) void* emuAlloc(size_t size) {
	return malloc(size);
}

EXPORT(emu_free) void emuFree(void* p) {
	free(p);
}

EXPORT(emu_unload) void emuUnload(void) {
	if (core) {
		mCoreConfigDeinit(&core->config);
		core->deinit(core);
		core = NULL;
	}
	free(romData);
	romData = NULL;
}

/* Starts the game. Takes ownership of rom (from emu_alloc). save may be NULL or shorter than 128 KiB: the rest reads as
 * erased flash, as on a fresh cartridge. Returns 1 on success. */
EXPORT(emu_load) int emuLoad(uint8_t* rom, size_t romSize, const uint8_t* save, size_t saveSize) {
	emuUnload();
	mLogSetDefaultLogger(&logger);
	romData = rom;
	struct VFile* vf = VFileFromMemory(romData, romSize);
	if (!vf) {
		return 0;
	}
	core = GBACoreCreate();
	if (!core) {
		vf->close(vf);
		return 0;
	}
	mCoreInitConfig(core, NULL);
	core->init(core);
	struct mCoreOptions opts = {
		.useBios = false, /* mGBA's built-in BIOS, as My Boy uses by default */
		.volume = 0x100,
	};
	mCoreConfigLoadDefaults(&core->config, &opts);
	mCoreLoadConfig(core);
	core->setVideoBuffer(core, screen, SCREEN_W);
	core->setAudioBufferSize(core, AUDIO_MAX);
	if (!core->loadROM(core, vf)) {
		emuUnload();
		return 0;
	}
	memset(saveData, 0xFF, SAVE_MAX);
	if (save && saveSize) {
		memcpy(saveData, save, saveSize < SAVE_MAX ? saveSize : SAVE_MAX);
	}
	struct VFile* sv = VFileFromMemory(saveData, SAVE_MAX);
	if (sv && !core->loadSave(core, sv)) {
		sv->close(sv);
	}
	memset(&callbacks, 0, sizeof(callbacks));
	callbacks.savedataUpdated = _savedataUpdated;
	callbacks.videoFrameEnded = _videoFrameEnded;
	core->addCoreCallbacks(core, &callbacks);
	core->reset(core);
	savesSettled = 0;
	errorsLogged = 0;
	return 1;
}

/* One frame with these buttons held (bit 0 A, 1 B, 2 Select, 3 Start, 4 Right, 5 Left, 6 Up, 7 Down, 8 R, 9 L). */
EXPORT(emu_run_frame) void emuRunFrame(uint32_t keys) {
	if (!core) {
		return;
	}
	core->setKeys(core, keys);
	core->runFrame(core);
}

/* (v171) Draw one frame in n + 1 only: the game runs the same, its picture is just not made. 0 draws them all. */
EXPORT(emu_frameskip) void emuFrameskip(int n) {
	if (core) {
		struct GBA* gba = core->board;
		gba->video.frameskip = n;
		if (gba->video.frameskipCounter > n) {
			gba->video.frameskipCounter = n;
		}
	}
}

EXPORT(emu_reset) void emuReset(void) {
	if (core) {
		core->reset(core);
	}
}

/* 240x160 pixels, 4 bytes each: red, green, blue, then a byte the page sets to opaque. */
EXPORT(emu_screen) mColor* emuScreen(void) {
	return screen;
}

EXPORT(emu_audio_rate) unsigned emuAudioRate(void) {
	return core ? core->audioSampleRate(core) : 0;
}

/* Moves the sound made since the last call into emu_audio_buffer (interleaved stereo, 16-bit); returns how many pairs. */
EXPORT(emu_audio_read) size_t emuAudioRead(void) {
	if (!core) {
		return 0;
	}
	return mAudioBufferRead(core->getAudioBuffer(core), audioOut, AUDIO_MAX);
}

EXPORT(emu_audio_buffer) int16_t* emuAudioBuffer(void) {
	return audioOut;
}

/* The save as the game has written it so far (always the 128 KiB buffer; emu_save_size says how much the game uses). */
EXPORT(emu_save_data) uint8_t* emuSaveData(void) {
	return saveData;
}

EXPORT(emu_save_size) size_t emuSaveSize(void) {
	if (!core) {
		return 0;
	}
	struct GBA* gba = core->board;
	size_t size = GBASavedataSize(&gba->memory.savedata);
	return size > SAVE_MAX ? SAVE_MAX : size;
}

EXPORT(emu_save_type) int emuSaveType(void) {
	if (!core) {
		return -1;
	}
	struct GBA* gba = core->board;
	return gba->memory.savedata.type;
}

/* How many times the game has finished writing its save since the last call. */
EXPORT(emu_saves_settled) unsigned emuSavesSettled(void) {
	unsigned n = savesSettled;
	savesSettled = 0;
	return n;
}

/* Whether the game is writing its save, or wrote to it within the last few frames: the Play screen runs at full speed
 * through a save, which Radical Red writes byte by byte for about 14 seconds of game time. */
EXPORT(emu_save_busy) int emuSaveBusy(void) {
	if (!core) {
		return 0;
	}
	struct GBA* gba = core->board;
	return gba->memory.savedata.dirty != 0;
}

/* For checks: frames the core has finished, and the save's dirty flags and write mapping. */
EXPORT(emu_debug) uint32_t emuDebug(int what) {
	if (!core) {
		return 0;
	}
	struct GBA* gba = core->board;
	switch (what) {
	case 0:
		return framesEnded;
	case 1:
		return gba->memory.savedata.dirty;
	case 2:
		return gba->memory.savedata.mapMode;
	case 3:
		return gba->memory.savedata.vf != NULL;
	case 4:
		return gba->memory.savedata.dirtAge;
	default:
		return 0;
	}
}

EXPORT(emu_errors) unsigned emuErrors(void) {
	return errorsLogged;
}

/* The GBA's 256 KiB of work RAM (0x02000000) and 32 KiB of fast RAM (0x03000000), read in place. */
EXPORT(emu_ewram) void* emuEwram(void) {
	return core ? ((struct GBA*) core->board)->memory.wram : NULL;
}

EXPORT(emu_iwram) void* emuIwram(void) {
	return core ? ((struct GBA*) core->board)->memory.iwram : NULL;
}

EXPORT(emu_read8) uint32_t emuRead8(uint32_t address) {
	return core ? core->busRead8(core, address) : 0;
}

EXPORT(emu_frame_count) uint32_t emuFrameCount(void) {
	return core ? core->frameCounter(core) : 0;
}

EXPORT(emu_has_rtc) int emuHasRtc(void) {
	if (!core) {
		return 0;
	}
	struct GBA* gba = core->board;
	return !!(gba->memory.hw.devices & HW_RTC);
}

/* A snapshot of the whole machine except the save's contents (keep emu_save_data with it to resume exactly). */
EXPORT(emu_state_size) size_t emuStateSize(void) {
	return core ? core->stateSize(core) : 0;
}

EXPORT(emu_state_save) int emuStateSave(void* out) {
	return core && core->saveState(core, out);
}

EXPORT(emu_state_load) int emuStateLoad(const void* in) {
	return core && core->loadState(core, in);
}
