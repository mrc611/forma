package axes

import (
	"bytes"
	"encoding/json"
	"sort"
)

var symbolicSystems = map[string]struct{}{
	"numerology": {},
	"astrology":  {},
	"design":     {},
}

type symbolicBlock struct {
	Key    string
	System string
	Tags   []string
}

// parsePortrait walks the saved portrait without assuming one JSON path. It
// finds every object with a string "system" and a "tags" array, and dedupes
// by "key" (or by system+tags when a record has no key).
func parsePortrait(raw json.RawMessage) ([]symbolicBlock, bool, error) {
	if len(raw) == 0 || bytes.Equal(bytes.TrimSpace(raw), []byte("null")) {
		return nil, false, nil
	}
	var value any
	if err := json.Unmarshal(raw, &value); err != nil {
		return nil, false, err
	}
	candidates := make([]symbolicBlock, 0)
	walkPortrait(value, &candidates)

	// Map iteration order is random; sort before deduping so the result is
	// deterministic even if a portrait contains conflicting duplicates.
	sort.SliceStable(candidates, func(i, j int) bool {
		if candidates[i].Key != candidates[j].Key {
			return candidates[i].Key < candidates[j].Key
		}
		if candidates[i].System != candidates[j].System {
			return candidates[i].System < candidates[j].System
		}
		return joinTags(candidates[i].Tags) < joinTags(candidates[j].Tags)
	})
	blocks := make([]symbolicBlock, 0, len(candidates))
	seen := make(map[string]struct{}, len(candidates))
	for _, block := range candidates {
		if _, exists := seen[block.Key]; exists {
			continue
		}
		seen[block.Key] = struct{}{}
		blocks = append(blocks, block)
	}
	return blocks, true, nil
}

func walkPortrait(value any, blocks *[]symbolicBlock) {
	switch node := value.(type) {
	case map[string]any:
		system, _ := node["system"].(string)
		tagsRaw, hasTags := node["tags"].([]any)
		if system != "" && hasTags {
			tags := make([]string, 0, len(tagsRaw))
			for _, rawTag := range tagsRaw {
				if tag, ok := rawTag.(string); ok {
					tags = append(tags, tag)
				}
			}
			if len(tags) > 0 {
				sort.Strings(tags)
				key, _ := node["key"].(string)
				if key == "" {
					key = system + "\x00" + joinTags(tags)
				}
				*blocks = append(*blocks, symbolicBlock{Key: key, System: system, Tags: tags})
			}
		}
		for _, child := range node {
			walkPortrait(child, blocks)
		}
	case []any:
		for _, child := range node {
			walkPortrait(child, blocks)
		}
	}
}

func joinTags(tags []string) string {
	out := ""
	for i, tag := range tags {
		if i > 0 {
			out += "\x00"
		}
		out += tag
	}
	return out
}

func hasAnyTag(tags, wanted []string) bool {
	for _, tag := range tags {
		for _, candidate := range wanted {
			if tag == candidate {
				return true
			}
		}
	}
	return false
}

func symbolicVoice(axis Axis, blocks []symbolicBlock, available bool) Voice {
	voice := Voice{Source: SourceSymbolic, State: "unavailable"}
	if !available {
		return voice
	}
	voice.State = "silent"

	poles := poleOrder(axis)
	systems := make(map[Pole]map[string]struct{}, len(poles))
	for _, pole := range poles {
		systems[pole] = make(map[string]struct{})
	}
	for _, block := range blocks {
		if _, known := symbolicSystems[block.System]; !known {
			continue
		}
		for _, pole := range poles {
			if hasAnyTag(block.Tags, axis.Tags[pole]) {
				systems[pole][block.System] = struct{}{}
			}
		}
	}

	systemsJSON := make(map[string][]string, len(poles))
	emphasized := make([]string, 0, len(poles))
	singleSystem := make([]string, 0, len(poles))
	for _, pole := range poles {
		names := make([]string, 0, len(systems[pole]))
		for name := range systems[pole] {
			names = append(names, name)
		}
		sort.Strings(names)
		if len(names) > 0 {
			systemsJSON[string(pole)] = names
		}
		switch {
		case len(names) >= MinSystems:
			emphasized = append(emphasized, string(pole))
		case len(names) == 1:
			singleSystem = append(singleSystem, string(pole))
		}
	}

	if len(systemsJSON) > 0 {
		voice.Systems = systemsJSON
	}
	if len(emphasized) > 0 {
		voice.Emphasized = emphasized
	}
	if len(singleSystem) > 0 {
		voice.SingleSystem = singleSystem
	}

	switch {
	case len(emphasized) == 1:
		voice.State = "emphasized"
		pole := Pole(emphasized[0])
		voice.Pole = &pole
	case len(emphasized) > 1:
		// Both poles emphasised: symbolic voice stays silent.
		voice.State = "silent"
	case len(singleSystem) > 0:
		voice.State = "single_system"
	default:
		voice.State = "silent"
	}
	return voice
}
