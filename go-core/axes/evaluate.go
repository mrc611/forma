package axes

// Evaluate computes the five axes from user-scoped input. It is pure and
// deterministic: the same Input always produces the same Result. AI never
// participates.
func Evaluate(input Input) (Result, error) {
	blocks, portraitAvailable, err := parsePortrait(input.Portrait)
	if err != nil {
		return Result{}, err
	}
	result := Result{
		Version:       Version,
		MappingStatus: MappingStatus,
		AIUsed:        false,
		Test: TestMeta{
			Instrument:        TestInstrument,
			Source:            TestSource,
			License:           TestLicense,
			TranslationStatus: TestTranslationStatus,
			Midpoint:          TestMidpoint,
			Range:             TestScoringRange,
			Note:              TestScoringExplanation,
		},
		Axes:  make([]AxisResult, 0, len(registry)),
		Notes: append([]string(nil), resultNotes...),
	}

	for _, axis := range Registry() {
		// Display order is always: experience, test, symbolic.
		voices := []Voice{
			experienceVoice(axis, input.Cards),
			testVoice(axis, input.Test),
			symbolicVoice(axis, blocks, portraitAvailable),
		}
		status := axisStatus(voices)

		poles := make(map[string]string, len(axis.Poles))
		for pole, label := range axis.Poles {
			poles[string(pole)] = label
		}
		result.Axes = append(result.Axes, AxisResult{
			ID:          axis.ID,
			Title:       axis.Title,
			Type:        axis.Type,
			Poles:       poles,
			LowLabel:    axis.LowLabel,
			Status:      status,
			StatusLabel: statusLabels[status],
			Chips:       axisChips(voices),
			Voices:      voices,
			Offer:       buildOffer(axis, status, voices),
		})
	}
	return result, nil
}
