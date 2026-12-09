package space.xiaokubao.schedule;

import static org.junit.Assert.*;

import org.junit.Test;

public class ExampleUnitTest {

    @Test
    public void addition_isCorrect() throws Exception {
        assertEquals(4, 2 + 2);
    }

    @Test
    public void widgetUndoneMarkerFollowsCreatorFilter() throws Exception {
        WidgetSnapshot snap = WidgetSnapshot.parse(""
                + "{\"today\":\"2026-12-09\",\"from\":\"2026-12-07\",\"to\":\"2026-12-13\","
                + "\"meId\":\"u1\",\"users\":[{\"id\":\"u1\",\"name\":\"A\"},{\"id\":\"u2\",\"name\":\"B\"}],"
                + "\"tasks\":["
                + "{\"id\":\"a-open\",\"date\":\"2026-12-09\",\"createdBy\":\"u1\",\"done\":false},"
                + "{\"id\":\"a-done\",\"date\":\"2026-12-09\",\"createdBy\":\"u1\",\"done\":true},"
                + "{\"id\":\"b-open\",\"date\":\"2026-12-09\",\"createdBy\":\"u2\",\"done\":false}]}");

        assertTrue(ScheduleWidgetProvider.dayHasUndone(snap, "2026-12-09", "all"));
        assertTrue(ScheduleWidgetProvider.dayHasUndone(snap, "2026-12-09", "me"));
        assertTrue(ScheduleWidgetProvider.dayHasUndone(snap, "2026-12-09", "u2"));

        snap.tasks.removeIf(t -> "a-open".equals(t.id));
        assertFalse("A完成后，B未完成不能点亮A筛选的小点",
                ScheduleWidgetProvider.dayHasUndone(snap, "2026-12-09", "me"));
        assertTrue("全部成员仍由B的未完成任务点亮",
                ScheduleWidgetProvider.dayHasUndone(snap, "2026-12-09", "all"));

        snap.tasks.removeIf(t -> "b-open".equals(t.id));
        assertFalse(ScheduleWidgetProvider.dayHasUndone(snap, "2026-12-09", "all"));
    }

    @Test
    public void counterValueClampAllowsSignedValues() {
        assertEquals(-7, CounterStore.clamp(-7));
        assertEquals(0, CounterStore.clamp(0));
        assertEquals(7, CounterStore.clamp(7));
        assertEquals(-999999, CounterStore.clamp(-1000000));
        assertEquals(999999, CounterStore.clamp(1000000));
    }

    @Test
    public void counterDeltaClampPreservesRepeatedDecrements() {
        assertEquals(-2, CounterStore.clampDelta(-1L + -1L));
        assertEquals(-5, CounterStore.clampDelta(-1L + -1L + -1L + -1L + -1L));
        assertEquals(2, CounterStore.clampDelta(1L + 1L));
        assertEquals(10000, CounterStore.clampDelta(10001L));
        assertEquals(-10000, CounterStore.clampDelta(-10001L));
    }
}
